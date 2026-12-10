require('reflect-metadata');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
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
    const places = (
      await pool.query(
        `SELECT id,longitude,latitude FROM places WHERE city_id=$1
      AND source='curated' AND longitude IS NOT NULL AND suggested_duration_minutes<=120
      ORDER BY (longitude-$2)^2+(latitude-$3)^2 LIMIT 2`,
        [base.city_id, base.longitude, base.latitude],
      )
    ).rows;
    assert.equal(places.length, 2);
    let result = await request(
      '/trips',
      { title: '交通酒店集成测试', cityId: base.city_id },
      token,
    );
    assert.equal(result.status, 201);
    let trip = result.body;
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
    assert.equal(trip.days.flatMap((d) => d.items).length, 2);
    assert.ok(trip.days[0].items[0].startTime > '11:00');
    result = await request(path + '/logistics', undefined, token, 'GET');
    assert.equal(result.body.days[1].origin.id, stayId);
    assert.deepEqual(
      result.body.days.flatMap((d) => d.conflicts),
      [],
    );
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
      (await request(path + '/replan', { expectedRevision: trip.revision }, token)).status,
      422,
    );
    const unchanged = await request(path, undefined, token, 'GET');
    assert.deepEqual(unchanged.body.days, trip.days);
    assert.equal(unchanged.body.revision, trip.revision);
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
    if (process.env.TRANSPORT_PLAYWRIGHT_MODULE)
      await require('../../scripts/ui-transport-smoke.cjs').transportUiSmoke({
        base: await app.getUrl(),
        session: owner,
        trip,
        request,
      });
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
