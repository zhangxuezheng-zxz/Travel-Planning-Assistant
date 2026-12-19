require('reflect-metadata');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { Pool } = require('pg');
const { createApp } = require('../../dist/app');
const { FootprintsModule } = require('../../dist/footprints/footprints.module');
const { GeoService } = require('../../dist/integrations/amap/geo.service');
const { AmapLocationService } = require('../../dist/footprints/amap-location.service');
const { ticketReminders } = require('@travel/shared/trip-logistics');
const databaseUrl = process.env.TRIP_TEST_DATABASE_URL;

test(
  '交通票、酒店、排程：真实 HTTP 与 PostgreSQL 的用户隔离、持久化、版本冲突及完整生命周期',
  { skip: !databaseUrl },
  async (t) => {
    assert.match(new URL(databaseUrl).pathname, /_test$/);
    const pool = new Pool({ connectionString: databaseUrl });
    const accounts = [];
    let app;
    t.after(async () => {
      if (app) await app.close();
      await pool.query('DELETE FROM users WHERE email=ANY($1::text[])', [accounts]);
      await pool.end();
    });
    Object.assign(process.env, {
      DATABASE_URL: databaseUrl,
      NODE_ENV: 'test',
      AUTH_DELIVERY_MODE: 'local',
      AUTH_TOKEN_SECRET: 'transport-integration-only-secret-32bytes',
      AMAP_WEB_SERVICE_KEY: '',
      B_LLM_ENABLED: 'false',
    });
    async function start() {
      app = await createApp({ logger: false, abortOnError: false });
      app.get(GeoService).route = async (from, to) => ({
        durationMinutes: 10,
        source: 'provider',
        warnings: [],
        paths: [
          [
            [from.longitude, from.latitude],
            [to.longitude, to.latitude],
          ],
        ],
      });
      await app.listen(0, '127.0.0.1');
    }
    await start();
    async function request(path, body, token, method = 'POST') {
      const response = await fetch((await app.getUrl()) + '/api' + path, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return { status: response.status, body: await response.json().catch(() => null) };
    }
    async function register() {
      const email = randomUUID() + '@transport-test.invalid';
      accounts.push(email);
      const code = await request('/auth/code', {
        channel: 'email',
        target: email,
        purpose: 'register',
      });
      assert.equal(code.status, 200);
      const account = await request('/auth/register', {
        email,
        password: 'Transport-Integration-2026',
        displayName: '交通测试',
        code: code.body.developmentCode,
      });
      assert.equal(account.status, 201);
      return account.body;
    }
    const owner = await register(),
      other = await register(),
      token = owner.accessToken;
    const base = (
      await pool.query(`SELECT city_id,longitude,latitude FROM places
      WHERE source='curated' AND longitude IS NOT NULL ORDER BY suggested_duration_minutes,id LIMIT 1`)
    ).rows[0];
    const availablePlaces = (
      await pool.query(
        `SELECT id,longitude,latitude FROM places WHERE city_id=$1
      AND source='curated' AND longitude IS NOT NULL AND suggested_duration_minutes<=120
      ORDER BY (longitude-$2)^2+(latitude-$3)^2 LIMIT 4`,
        [base.city_id, base.longitude, base.latitude],
      )
    ).rows;
    assert.equal(availablePlaces.length, 4);
    const places = availablePlaces.slice(0, 3);
    assert.equal(places.length, 3);
    let result = await request(
      '/trips',
      { title: '交通酒店集成测试', cityId: base.city_id },
      token,
    );
    assert.equal(result.status, 201);
    let trip = result.body;
    assert.equal(trip.planningInput.scheduleMode, 'free');
    result = await request(
      '/trips/' + trip.id,
      {
        expectedRevision: trip.revision,
        planningInput: {
          startDate: '2026-12-31',
          endDate: '2027-01-01',
          pace: 'standard',
          transportMode: 'driving',
          themes: [],
        },
      },
      token,
      'PATCH',
    );
    assert.equal(result.status, 200);
    trip = result.body;
    result = await request(
      '/trips/' + trip.id + '/selections',
      { expectedRevision: trip.revision, placeIds: places.map((p) => p.id) },
      token,
      'PUT',
    );
    assert.equal(result.status, 200);
    trip = result.body;
    const proposal = await request('/recommendations/itinerary', trip.planningInput, token);
    assert.equal(proposal.status, 200);
    result = await request(
      '/trips/' + trip.id + '/apply-proposal',
      { expectedRevision: trip.revision, proposalId: proposal.body.proposalId },
      token,
    );
    assert.equal(result.status, 200);
    trip = result.body;
    const path = '/trips/' + trip.id;
    const tickets = path + '/transport-tickets';
    assert.equal((await request(tickets, undefined, undefined, 'GET')).status, 401);
    assert.equal((await request(tickets, undefined, other.accessToken, 'GET')).status, 404);
    assert.equal(
      (await request(path + '/logistics', undefined, other.accessToken, 'GET')).status,
      404,
    );
    const input = {
      expectedRevision: 0,
      type: 'train',
      role: 'arrival',
      number: 'G123',
      departureStation: '出发站',
      arrivalStation: '到达站',
      departureAt: '2026-12-30T23:00:00+08:00',
      arrivalAt: '2026-12-31T10:00:00+08:00',
      bufferMinutes: 60,
      reminderEnabled: true,
      reminderLeadMinutes: 60,
      reminderCompleted: false,
      completed: false,
    };
    assert.equal((await request(tickets, { ...input, ownerId: other.user.id }, token)).status, 400);
    assert.equal(
      (await request(tickets, { ...input, arrivalAt: input.departureAt }, token)).status,
      400,
    );
    assert.equal((await request(tickets, input, other.accessToken)).status, 404);
    result = await request(tickets, input, token);
    assert.equal(result.status, 200);
    let saved = result.body.items[0];
    assert.equal(saved.departureAt, input.departureAt);
    assert.equal(
      (await request(tickets + '/' + saved.id, { ...input, expectedRevision: 999 }, token, 'PATCH'))
        .status,
      409,
    );
    const conflict = await request(path + '/logistics', undefined, token, 'GET');
    assert.equal(conflict.status, 200);
    assert.ok(conflict.body.days[0].conflicts.length > 0);
    const region = (await pool.query('SELECT adcode FROM destinations WHERE id=$1', [base.city_id]))
      .rows[0].adcode;
    app.select(FootprintsModule).get(AmapLocationService, { strict: true }).resolve = async () => ({
      placeName: '测试酒店',
      placeAddress: '酒店地址',
      longitude: Number(places[0].longitude),
      latitude: Number(places[0].latitude),
      cityAdcode: region,
    });
    result = await request(
      path + '/stays',
      {
        expectedRevision: 0,
        name: '酒店',
        address: '地址',
        checkInDate: '2026-12-31',
        checkOutDate: '2027-01-02',
        poiId: 'TEST_HOTEL',
      },
      token,
    );
    assert.equal(result.status, 200);
    const stayId = result.body.items[0].id;
    result = await request(path + '/replan', { expectedRevision: trip.revision }, token);
    assert.equal(result.status, 200, JSON.stringify(result.body));
    trip = result.body;
    assert.equal(trip.days.flatMap((d) => d.items).length, 3);
    const connectingLegs = trip.days.flatMap((d) => d.items.slice(1));
    assert.ok(connectingLegs.length > 0);
    assert.ok(
      connectingLegs.every(
        (i) => i.travelTimeSource === 'provider' && i.travelMinutesFromPrevious === 10,
      ),
    );
    const persisted = await request(path, undefined, token, 'GET');
    assert.deepEqual(persisted.body.days, trip.days);
    assert.ok(trip.days[0].items[0].startTime > '11:00');
    result = await request(path + '/logistics', undefined, token, 'GET');
    assert.equal(result.body.days[1].origin.id, stayId);
    for (const day of result.body.days) {
      assert.equal(day.firstTransferSource, 'provider');
      assert.equal(day.returnHotel.id, stayId);
      assert.equal(day.returnTransferSource, 'provider');
      assert.equal(day.returnTransferMinutes, 10);
      assert.match(day.returnArrivalTime, /^\d{2}:\d{2}$/);
    }
    assert.deepEqual(
      result.body.days.flatMap((d) => d.conflicts),
      [],
    );
    // 修改景点与排程一次保存；拒绝重复、空列表、未知景点和跨用户写入。
    const replanPath = path + '/replan';
    for (const placeIds of [[], [places[0].id, places[0].id], [randomUUID()]])
      assert.equal(
        (await request(replanPath, { expectedRevision: trip.revision, placeIds }, token)).status,
        400,
      );
    assert.equal(
      (
        await request(
          replanPath,
          { expectedRevision: trip.revision, placeIds: [places[0].id] },
          other.accessToken,
        )
      ).status,
      404,
    );
    const revisedIds = [places[0].id, places[1].id, availablePlaces[3].id];
    result = await request(
      replanPath,
      { expectedRevision: trip.revision, placeIds: revisedIds },
      token,
    );
    assert.equal(result.status, 200, JSON.stringify(result.body));
    trip = result.body;
    assert.deepEqual(trip.planningInput.selectedPlaceIds, revisedIds);
    assert.deepEqual((await request(path, undefined, token, 'GET')).body.days, trip.days);
    const invalid = structuredClone(trip.days);
    invalid[0].items[0].startTime = '09:00';
    assert.equal(
      (
        await request(
          path + '/schedule',
          { expectedRevision: trip.revision, days: invalid },
          token,
          'PUT',
        )
      ).status,
      422,
    );
    const block = await request(
      tickets,
      { ...input, role: 'transfer', number: 'D999', arrivalAt: '2027-01-02T01:00:00+08:00' },
      token,
    );
    assert.equal(block.status, 200);
    const blocked = block.body.items.find((i) => i.number === 'D999');
    assert.equal(
      (
        await request(
          path + '/replan',
          { expectedRevision: trip.revision, placeIds: [places[0].id] },
          token,
        )
      ).status,
      422,
    );
    const unchanged = await request(path, undefined, token, 'GET');
    assert.deepEqual(unchanged.body.days, trip.days);
    assert.equal(unchanged.body.revision, trip.revision);
    assert.deepEqual(
      unchanged.body.planningInput.selectedPlaceIds,
      trip.planningInput.selectedPlaceIds,
    );
    assert.equal(
      (
        await request(
          tickets + '/' + blocked.id + '?expectedRevision=' + blocked.revision,
          undefined,
          token,
          'DELETE',
        )
      ).status,
      200,
    );
    result = await request(
      tickets + '/' + saved.id,
      { ...input, expectedRevision: saved.revision, reminderCompleted: true },
      token,
      'PATCH',
    );
    assert.equal(result.status, 200);
    saved = result.body.items[0];
    assert.equal(ticketReminders(trip.id, [saved]).length, 0);
    await app.close();
    app = undefined;
    await start();
    const realRoute = app.get(GeoService).route;
    app.get(GeoService).route = async () => {
      throw new Error('Provider unavailable');
    };
    assert.equal(
      (await request(path + '/replan', { expectedRevision: trip.revision }, token)).status,
      503,
    );
    const retained = await request(path, undefined, token, 'GET');
    assert.deepEqual(retained.body.days, trip.days);
    assert.equal(retained.body.revision, trip.revision);
    const jobsPath = path + '/replan-jobs';
    assert.equal((await request(jobsPath, { expectedRevision: trip.revision })).status, 401);
    assert.equal(
      (await request(jobsPath, { expectedRevision: trip.revision, refine: 'yes' }, token)).status,
      400,
    );
    app.get(GeoService).route = async (...args) => {
      const signal = args[4];
      await new Promise((resolve, reject) => {
        const timer = globalThis.setTimeout(resolve, 1000);
        const abort = () => {
          globalThis.clearTimeout(timer);
          reject(signal.reason);
        };
        if (signal.aborted) abort();
        else signal.addEventListener('abort', abort, { once: true });
      });
      return realRoute(...args);
    };
    const started = await request(jobsPath, { expectedRevision: trip.revision }, token);
    assert.equal(started.status, 202);
    assert.notEqual(started.body.status, 'completed');
    const jobPath = jobsPath + '/' + started.body.id;
    assert.equal((await request(jobPath, undefined, other.accessToken, 'GET')).status, 404);
    assert.equal((await request(jobPath + '/cancel', {}, other.accessToken)).status, 404);
    assert.equal((await request(jobPath + '/cancel', {}, token)).body.status, 'cancelled');
    assert.equal((await request(path, undefined, token, 'GET')).body.revision, trip.revision);
    app.get(GeoService).route = realRoute;
    const accepted = await request(jobsPath, { expectedRevision: trip.revision }, token);
    assert.equal(accepted.status, 202);
    let finished;
    for (let i = 0; i < 100; i++) {
      finished = (await request(jobsPath + '/' + accepted.body.id, undefined, token, 'GET')).body;
      if (['completed', 'failed'].includes(finished.status)) break;
      await new Promise((resolve) => globalThis.setTimeout(resolve, 25));
    }
    assert.equal(finished.status, 'completed', JSON.stringify(finished));
    trip = finished.result;
    assert.deepEqual((await request(path, undefined, token, 'GET')).body.days, trip.days);
    result = await request(tickets, undefined, token, 'GET');
    assert.equal(result.status, 200);
    assert.equal(result.body.items[0].reminderCompleted, true);
    assert.equal(result.body.items[0].id, saved.id);
    assert.equal(
      (
        await request(
          tickets + '/' + saved.id + '?expectedRevision=999',
          undefined,
          token,
          'DELETE',
        )
      ).status,
      409,
    );
    assert.equal(
      (
        await request(
          tickets + '/' + saved.id + '?expectedRevision=' + saved.revision,
          undefined,
          token,
          'DELETE',
        )
      ).status,
      200,
    );
    assert.deepEqual((await request(tickets, undefined, token, 'GET')).body.items, []);
    // 预核实不改正式日程；最终提交不再查询外部路线，且跨重启仍可用。
    async function prepareVerified(ids) {
      const accepted = await request(
        jobsPath + '/prepare',
        { expectedRevision: trip.revision, ...(ids ? { placeIds: ids } : {}) },
        token,
      );
      assert.equal(accepted.status, 202, JSON.stringify(accepted.body));
      let job = accepted.body;
      for (let i = 0; i < 120 && ['queued', 'running'].includes(job.status); i++) {
        await new Promise((resolve) => globalThis.setTimeout(resolve, 25));
        job = (await request(jobsPath + '/' + job.id, undefined, token, 'GET')).body;
      }
      assert.equal(job.status, 'completed', JSON.stringify(job));
      assert.equal(job.purpose, 'prepare');
      assert.ok(job.verifiedPlan?.id);
      assert.equal(job.result, undefined);
      return job.verifiedPlan;
    }
    assert.equal(
      (await request(jobsPath + '/prepare', { expectedRevision: trip.revision })).status,
      401,
    );
    assert.equal(
      (await request(jobsPath + '/prepare', { expectedRevision: trip.revision }, other.accessToken))
        .status,
      404,
    );
    const selected = [...trip.planningInput.selectedPlaceIds];
    const verified = await prepareVerified(selected);
    assert.deepEqual(
      (await request(path, undefined, token, 'GET')).body,
      trip,
      '提前核实不能修改正式行程',
    );
    const applyPath = path + '/verified-plans/' + verified.id + '/apply';
    assert.equal(
      (await request(applyPath, { expectedRevision: trip.revision }, other.accessToken)).status,
      404,
    );
    const verifiedCount = (
      await pool.query('SELECT count(*) FROM trip_verified_plans WHERE trip_id=$1', [trip.id])
    ).rows[0].count;
    await app.close();
    app = undefined;
    await start();
    let routeCalls = 0;
    const provider = app.get(GeoService).route;
    app.get(GeoService).route = async () => {
      routeCalls++;
      throw new Error('Apply must never query Amap');
    };
    const reused = await prepareVerified(selected);
    assert.equal(reused.id, verified.id, '重启后应复用数据库里的已核实方案');
    assert.equal(
      (await pool.query('SELECT count(*) FROM trip_verified_plans WHERE trip_id=$1', [trip.id]))
        .rows[0].count,
      verifiedCount,
    );
    const began = performance.now();
    const appliedPlan = await request(applyPath, { expectedRevision: trip.revision }, token);
    const elapsed = Math.round(performance.now() - began);
    assert.equal(appliedPlan.status, 200, JSON.stringify(appliedPlan.body));
    assert.ok(elapsed < 3000, '已准备方案的 HTTP 校验及真实数据库提交需在3秒内');
    assert.equal(routeCalls, 0);
    trip = appliedPlan.body;
    assert.deepEqual(trip.planningInput.selectedPlaceIds, selected);
    assert.deepEqual((await request(path, undefined, token, 'GET')).body.days, trip.days);
    console.log('已核实方案 HTTP + PostgreSQL 最终保存：' + elapsed + 'ms；高德新增请求：0');
    assert.equal(
      (await request(applyPath, { expectedRevision: trip.revision }, token)).status,
      409,
      '不能重复提交旧版本方案',
    );
    app.get(GeoService).route = provider;
    const stale = await prepareVerified();
    const previous = (await pool.query('SELECT state FROM trip_state WHERE trip_id=$1', [trip.id]))
      .rows[0].state;
    await pool.query(
      "UPDATE trip_state SET state=jsonb_set(state, '{stays,0,name}', to_jsonb('酒店已变更'::text)) WHERE trip_id=$1",
      [trip.id],
    );
    assert.equal(
      (
        await request(
          path + '/verified-plans/' + stale.id + '/apply',
          { expectedRevision: trip.revision },
          token,
        )
      ).status,
      409,
      '酒店变化必须拒绝旧方案',
    );
    await pool.query('UPDATE trip_state SET state=$2::jsonb WHERE trip_id=$1', [
      trip.id,
      JSON.stringify(previous),
    ]);
    await pool.query(
      "UPDATE trip_verified_plans SET expires_at=now()-interval '1 second' WHERE id=$1",
      [stale.id],
    );
    assert.equal(
      (
        await request(
          path + '/verified-plans/' + stale.id + '/apply',
          { expectedRevision: trip.revision },
          token,
        )
      ).status,
      410,
    );
    assert.deepEqual((await request(path, undefined, token, 'GET')).body.days, trip.days);
    if (process.env.TRANSPORT_PLAYWRIGHT_MODULE)
      trip = await require('../../scripts/ui-transport-smoke.cjs').transportUiSmoke({
        base: await app.getUrl(),
        session: owner,
        trip,
        request,
      });
    // 合并main后，自由安排仍可编辑早出发和自定义时长；预核实不静默保存。
    const switched = await request(
      path,
      { expectedRevision: trip.revision, planningInput: { scheduleMode: 'free' } },
      token,
      'PATCH',
    );
    assert.equal(switched.status, 200, JSON.stringify(switched.body));
    assert.deepEqual(switched.body.days, trip.days);
    trip = switched.body;
    const freeDays = structuredClone(trip.days);
    const freeDay = freeDays.find((day) => day.items.length);
    assert.ok(freeDay, '自由模式测试需要一天已有景点');
    freeDay.items[0].startTime = '06:00';
    freeDay.items[0].durationMinutes = 20;
    const editedFree = await request(
      path + '/schedule',
      { expectedRevision: trip.revision, days: freeDays },
      token,
      'PUT',
    );
    assert.equal(editedFree.status, 200, JSON.stringify(editedFree.body));
    trip = editedFree.body;
    const freeSnapshot = structuredClone(trip);
    const freePlan = await prepareVerified();
    assert.deepEqual((await request(path, undefined, token, 'GET')).body, freeSnapshot);
    const freeApplied = await request(
      path + '/verified-plans/' + freePlan.id + '/apply',
      { expectedRevision: trip.revision },
      token,
    );
    assert.equal(freeApplied.status, 200, JSON.stringify(freeApplied.body));
    trip = freeApplied.body;
    assert.equal(trip.planningInput.scheduleMode, 'free');
    const freePlaceId = freeDay.items[0].placeId;
    assert.equal(
      trip.days.flatMap((day) => day.items).find((item) => item.placeId === freePlaceId)
        .durationMinutes,
      20,
    );
    assert.equal(
      (await request(path, undefined, token, 'GET')).body.planningInput.scheduleMode,
      'free',
    );
    // 再建票后删除行程，验证级联清理。
    assert.equal((await request(tickets, input, token)).status, 200);
    assert.equal(
      (await request(path + '?expectedRevision=' + trip.revision, undefined, token, 'DELETE'))
        .status,
      204,
    );
    assert.equal(
      Number(
        (await pool.query('SELECT count(*) FROM transport_tickets WHERE trip_id=$1', [trip.id]))
          .rows[0].count,
      ),
      0,
    );
  },
);
