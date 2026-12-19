require('reflect-metadata');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool, Client } = require('pg');
const { ServiceUnavailableException } = require('@nestjs/common');
const { createApp } = require('../../dist/app');
const { AmapLocationService } = require('../../dist/footprints/amap-location.service');
const { seedB } = require('../../scripts/seed-b.cjs');
const databaseUrl = process.env.TRIP_TEST_DATABASE_URL;

test(
  'trip activities and curated additions persist over real HTTP/PostgreSQL',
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
    const seed = new Client({ connectionString: databaseUrl });
    await seed.connect();
    try {
      await seedB(seed);
    } finally {
      await seed.end();
    }
    Object.assign(process.env, {
      DATABASE_URL: databaseUrl,
      NODE_ENV: 'test',
      AUTH_DELIVERY_MODE: 'local',
      AUTH_TOKEN_SECRET: 'trip-activity-integration-only-secret-32bytes',
      AMAP_WEB_SERVICE_KEY: '',
      B_LLM_ENABLED: 'false',
    });
    app = await createApp({ logger: false, abortOnError: false });
    const { FootprintsModule } = require('../../dist/footprints/footprints.module');
    const amap = app.select(FootprintsModule).get(AmapLocationService, { strict: true });
    const city = (
      await pool.query(
        'SELECT city_id FROM places GROUP BY city_id HAVING count(*)>=2 ORDER BY city_id LIMIT 1',
      )
    ).rows[0].city_id;
    const adcode = (await pool.query('SELECT adcode FROM destinations WHERE id=$1', [city])).rows[0]
      .adcode;
    const places = (
      await pool.query(
        'SELECT id,suggested_duration_minutes FROM places WHERE city_id=$1 ORDER BY suggested_duration_minutes,id',
        [city],
      )
    ).rows;
    let searches = 0,
      resolves = 0;
    const location = {
      poiId: 'POI_TEST',
      name: '测试咖啡馆',
      address: '测试地址',
      longitude: 120.15,
      latitude: 30.24,
      coordinateSystem: 'GCJ-02',
      cityAdcode: adcode,
      cityName: '测试城市',
      provinceName: null,
      provinceAdcode: null,
    };
    amap.searchPlaces = async (keyword, region) => {
      searches++;
      assert.equal(region, adcode);
      return [location];
    };
    amap.resolve = async (_lon, _lat, _system, poiId) => {
      resolves++;
      if (poiId === 'FAIL') throw new ServiceUnavailableException('Provider unavailable');
      return {
        poiId,
        placeName: location.name,
        placeAddress: location.address,
        longitude: location.longitude,
        latitude: location.latitude,
        cityAdcode: poiId === 'OTHER' ? '990100' : adcode,
      };
    };
    await app.listen(0, '127.0.0.1');
    const base = await app.getUrl();
    async function request(path, body, token, method = 'POST') {
      const response = await fetch(base + '/api' + path, {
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
      const email = randomUUID() + '@trip-test.invalid';
      accounts.push(email);
      const credentials = {
        email,
        password: 'Strong-Travel-Password-2026',
        displayName: '活动测试',
      };
      assert.equal((await request('/auth/register', credentials)).status, 400);
      const verification = await request('/auth/code', {
        channel: 'email',
        target: email,
        purpose: 'register',
      });
      assert.equal(verification.status, 200);
      assert.match(verification.body.developmentCode, /^\d{6}$/);
      const result = await request('/auth/register', {
        ...credentials,
        code: verification.body.developmentCode,
      });
      assert.equal(result.status, 201);
      assert.equal(result.body.user.emailVerified, true);
      return result.body;
    }
    const owner = await register(),
      other = await register();
    const token = owner.accessToken;
    let trip;
    async function plan() {
      let result = await request('/trips', { title: '活动持久化测试', cityId: city }, token);
      assert.equal(result.status, 201);
      let current = result.body;
      result = await request(
        '/trips/' + current.id,
        {
          expectedRevision: current.revision,
          planningInput: {
            startDate: '2026-12-01',
            endDate: '2026-12-03',
            pace: 'standard',
            transportMode: 'walking',
            themes: [],
          },
        },
        token,
        'PATCH',
      );
      assert.equal(result.status, 200);
      current = result.body;
      result = await request(
        '/trips/' + current.id + '/selections',
        { expectedRevision: current.revision, placeIds: [places[0].id] },
        token,
        'PUT',
      );
      assert.equal(result.status, 200);
      current = result.body;
      const proposal = await request('/recommendations/itinerary', current.planningInput, token);
      assert.equal(proposal.status, 200);
      result = await request(
        '/trips/' + current.id + '/apply-proposal',
        { expectedRevision: current.revision, proposalId: proposal.body.proposalId },
        token,
      );
      assert.equal(result.status, 200);
      return result.body;
    }
    function input(overrides = {}) {
      return {
        expectedRevision: trip.revision,
        title: '咖啡小憩',
        notes: '靠窗的位置',
        date: '2026-12-01',
        startTime: '19:00',
        durationMinutes: 60,
        poiId: 'POI_TEST',
        ...overrides,
      };
    }
    async function fresh() {
      const result = await request('/trips/' + trip.id, undefined, token, 'GET');
      assert.equal(result.status, 200);
      return result.body;
    }
    const countsBefore = Number((await pool.query('SELECT count(*) AS n FROM places')).rows[0].n);
    trip = await plan();
    let activity;
    await t.test('单独修改或清空行程预算不重置安排、不写回账号偏好', async () => {
      const me = async () =>
        (await request('/users/me', undefined, token, 'GET')).body.travelPreferences;
      const prefs = await me();
      const change = (amount) =>
        request(
          '/trips/' + trip.id,
          { expectedRevision: trip.revision, dailyBudget: amount },
          token,
          'PATCH',
        );
      for (const invalid of [0, -1, 3.5, '100', 100001])
        assert.equal((await change(invalid)).status, 400);
      for (const amount of [460, null]) {
        const before = trip.days;
        assert.equal((await change(amount)).status, 200);
        trip = await fresh();
        assert.equal(trip.dailyBudget, amount);
        assert.equal(trip.status, 'planned');
        assert.deepEqual(trip.days, before);
        assert.deepEqual(await me(), prefs);
      }
    });

    await t.test('external search is scoped to owned planned trip and selected city', async () => {
      const result = await request(
        '/trips/' + trip.id + '/activity-locations?keywords=' + encodeURIComponent('咖啡'),
        undefined,
        token,
        'GET',
      );
      assert.equal(result.status, 200);
      assert.equal(result.body[0].poiId, 'POI_TEST');
      assert.equal(
        (
          await request(
            '/trips/' + trip.id + '/activity-locations?keywords=x',
            undefined,
            other.accessToken,
            'GET',
          )
        ).status,
        404,
      );
      assert.equal(
        (
          await request(
            '/trips/' + trip.id + '/activity-locations?keywords=x',
            undefined,
            undefined,
            'GET',
          )
        ).status,
        401,
      );
      assert.equal(searches, 1);
    });
    await t.test(
      'activity saves verified POI coordinates and remains outside scenic selections',
      async () => {
        const result = await request('/trips/' + trip.id + '/activities', input(), token);
        assert.equal(result.status, 200);
        trip = result.body;
        activity = trip.activities[0];
        assert.equal(activity.source, 'amap');
        assert.equal(activity.placeName, location.name);
        assert.equal(activity.coordinates.longitude, location.longitude);
        assert.deepEqual(trip.planningInput.selectedPlaceIds, [places[0].id]);
        assert.equal(
          Number((await pool.query('SELECT count(*) AS n FROM places')).rows[0].n),
          countsBefore,
        );
        assert.deepEqual((await fresh()).activities, trip.activities);
        const saved = await request(
          '/trips/' + trip.id + '/schedule',
          { expectedRevision: trip.revision, days: trip.days },
          token,
          'PUT',
        );
        assert.equal(saved.status, 200);
        trip = saved.body;
        assert.equal(trip.activities[0].id, activity.id);
      },
    );
    await t.test(
      'chat context reads owned trips with scenic names and activities without writing',
      async () => {
        const before = await fresh();
        const response = await request('/trips/chat-context', undefined, token, 'GET');
        assert.equal(response.status, 200);
        assert.equal(response.body.total, 1);
        const context = response.body.items[0];
        assert.equal(context.id, trip.id);
        assert.equal(context.city.id, city);
        assert.equal(typeof context.city.name, 'string');
        assert.equal(context.startDate, trip.planningInput.startDate);
        const place = (
          await pool.query('SELECT name,address FROM places WHERE id=$1', [places[0].id])
        ).rows[0];
        assert.equal(context.selectedPlaces[0].name, place.name);
        assert.equal(context.selectedPlaces[0].address, place.address);
        assert.equal(context.days[0].items[0].place.name, place.name);
        assert.equal(context.days[0].items[0].startTime, trip.days[0].items[0].startTime);
        assert.deepEqual(context.activities, trip.activities);
        assert.equal(context.ownerId, undefined);
        const otherContext = await request(
          '/trips/chat-context',
          undefined,
          other.accessToken,
          'GET',
        );
        assert.equal(otherContext.status, 200);
        assert.deepEqual(otherContext.body.items, []);
        assert.equal(otherContext.body.total, 0);
        assert.equal(
          (await request('/trips/chat-context', undefined, undefined, 'GET')).status,
          401,
        );
        assert.equal(
          (await request('/trips/chat-context?ownerId=' + other.user.id, undefined, token, 'GET'))
            .status,
          400,
        );
        assert.deepEqual(await fresh(), before);
      },
    );
    await t.test('住宿：多段日期、服务端核验、账号隔离、降级、冲突与对话导入', async () => {
      const url = '/trips/' + trip.id + '/stays';
      const read = () => request(url, undefined, token, 'GET');
      assert.equal((await request(url, undefined, undefined, 'GET')).status, 401);
      assert.equal((await request(url, undefined, other.accessToken, 'GET')).status, 404);
      const initial = await read();
      assert.deepEqual(initial.body, { items: [], revision: 0 });
      await request(
        '/trips/' + trip.id + '/state',
        { stay: { name: '原有酒店', address: '原有地址' } },
        token,
        'PUT',
      );
      const legacy = (await read()).body;
      assert.equal(legacy.items[0].name, '原有酒店');
      assert.equal(legacy.items[0].checkInDate, null);
      assert.equal(legacy.items[0].location, null);
      const input = {
        expectedRevision: 0,
        name: '客户端名称',
        address: '客户端地址',
        checkInDate: '2026-12-01',
        checkOutDate: '2026-12-02',
        poiId: 'POI_TEST',
      };
      const forged = await request(url, { ...input, longitude: 1, latitude: 1 }, token);
      assert.equal(forged.status, 400);
      const chosen = await request(url + '/' + legacy.items[0].id, input, token, 'PATCH');
      assert.equal(chosen.status, 200);
      assert.equal(chosen.body.items[0].name, location.name);
      assert.equal(chosen.body.items[0].location.longitude, location.longitude);
      let list = chosen.body;
      for (const [patch, status] of [
        [{ checkInDate: '2026-02-30' }, 400],
        [{ checkInDate: null, checkOutDate: null }, 400],
        [{ checkOutDate: '2026-12-01' }, 400],
        [{ checkOutDate: '2026-12-05' }, 400],
        [{ poiId: 'OTHER' }, 400],
        [{ poiId: 'FAIL' }, 503],
        [{}, 409],
      ]) {
        const result = await request(
          url,
          { ...input, expectedRevision: list.revision, ...patch },
          token,
        );
        assert.equal(result.status, status, JSON.stringify(patch));
        assert.deepEqual((await read()).body, list);
      }
      const added = await request(
        url,
        {
          ...input,
          expectedRevision: list.revision,
          name: '第二家酒店',
          poiId: null,
          checkInDate: '2026-12-02',
          checkOutDate: '2026-12-04',
        },
        token,
      );
      assert.equal(added.status, 200);
      list = added.body;
      assert.equal(list.items.length, 2);
      assert.equal(list.items[1].location, null);
      assert.equal(
        (
          await request(
            url + '/' + list.items[0].id,
            { ...input, expectedRevision: 0 },
            token,
            'PATCH',
          )
        ).status,
        409,
      );
      const context = (await request('/trips/chat-context', undefined, token, 'GET')).body.items[0];
      assert.equal(context.stays.length, 2);
      assert.equal(context.days[0].stays[0].name, location.name);
      assert.equal(context.days[1].stays[0].name, '第二家酒店');
      assert.equal(context.days[2].stays[0].name, '第二家酒店');
      assert.equal(
        (await request('/trips/' + trip.id + '/state', { stays: [] }, token, 'PUT')).status,
        400,
      );
      assert.equal(
        (
          await request(
            '/trips/' + trip.id + '/state',
            { stayLocation: { longitude: 0, latitude: 0 } },
            token,
            'PUT',
          )
        ).status,
        400,
      );
      const packing = await request(
        '/trips/' + trip.id + '/state',
        { packing: [{ id: 'x', label: '护照', packed: true }] },
        token,
        'PUT',
      );
      assert.equal(packing.status, 200);
      assert.deepEqual((await read()).body, list);
      const id = list.items[0].id;
      assert.equal(
        (await request(url + '/' + id + '?expectedRevision=0', undefined, token, 'DELETE')).status,
        409,
      );
      const deleted = await request(
        url + '/' + id + '?expectedRevision=' + list.revision,
        undefined,
        token,
        'DELETE',
      );
      assert.equal(deleted.status, 200);
      assert.equal(deleted.body.items.length, 1);
      assert.equal(
        (await request('/trips/chat-context', undefined, token, 'GET')).body.items[0].days[0].stays
          .length,
        0,
      );
      assert.equal(
        (
          await request(
            url + '/' + deleted.body.items[0].id + '?expectedRevision=' + deleted.body.revision,
            undefined,
            token,
            'DELETE',
          )
        ).status,
        200,
      );
      assert.deepEqual((await read()).body.items, []);
    });
    await t.test('行李建议：读取上下文、勾选加入、去重、打包状态、并发写入与用户隔离', async () => {
      const url = '/trips/' + trip.id + '/packing-items';
      const suggestionsUrl = '/trips/' + trip.id + '/packing-suggestions';
      const before = (await request(url, undefined, token, 'GET')).body.items;
      const pendingCount = async () => {
        const result = await request('/trips?page=1&pageSize=100', undefined, token, 'GET');
        assert.equal(result.status, 200);
        return result.body.items.find((item) => item.id === trip.id).packingPendingCount;
      };
      const pendingBefore = before.filter((item) => !item.packed).length;
      assert.equal(await pendingCount(), pendingBefore);
      assert.equal((await request(suggestionsUrl, undefined, undefined, 'GET')).status, 401);
      assert.equal(
        (await request(suggestionsUrl, undefined, other.accessToken, 'GET')).status,
        404,
      );
      assert.equal((await request(url, undefined, other.accessToken, 'GET')).status, 404);
      const stayBase = (await request('/trips/' + trip.id + '/stays', undefined, token, 'GET'))
        .body;
      const stay = await request(
        '/trips/' + trip.id + '/stays',
        {
          expectedRevision: stayBase.revision,
          name: '测试酒店',
          address: '测试地址',
          poiId: null,
          checkInDate: '2026-12-01',
          checkOutDate: '2026-12-02',
        },
        token,
      );
      assert.equal(stay.status, 200);
      const generated = await request(suggestionsUrl, undefined, token, 'GET');
      assert.equal(generated.status, 200);
      assert.equal(generated.body.method, 'rules');
      assert.ok(generated.body.items.some((item) => item.id === 'toiletries'));
      assert.deepEqual((await request(url, undefined, token, 'GET')).body.items, before);
      assert.equal(
        (await request(url, { suggestionIds: ['identity'], ownerId: other.user.id }, token)).status,
        400,
      );
      assert.equal((await request(url, { suggestionIds: ['made-up-id'] }, token)).status, 400);
      assert.equal(
        (await request(url, { suggestionIds: ['identity', 'identity'] }, token)).status,
        400,
      );
      const added = await request(url, { suggestionIds: ['identity', 'toiletries'] }, token);
      assert.equal(added.status, 200);
      assert.equal(added.body.items.length, before.length + 2);
      assert.equal(await pendingCount(), pendingBefore + 2);
      const identity = added.body.items.find((item) => item.id === 'suggested:identity');
      assert.equal((await request(url, undefined, token, 'GET')).body.reminder, undefined);
      await request('/trips/' + trip.id + '/state', { packing: added.body.items }, token, 'PUT');
      assert.equal(await pendingCount(), pendingBefore + 2);
      assert.equal(identity.packed, false);
      assert.equal(
        (
          await request(
            url + '/' + encodeURIComponent(identity.id),
            { packed: true },
            other.accessToken,
            'PATCH',
          )
        ).status,
        404,
      );
      assert.equal(
        (
          await request(
            url + '/' + encodeURIComponent(identity.id),
            { packed: true },
            token,
            'PATCH',
          )
        ).status,
        200,
      );
      const again = await request(url, { suggestionIds: ['identity'] }, token);
      assert.equal(await pendingCount(), pendingBefore + 1);
      assert.equal(again.body.items.length, added.body.items.length);
      assert.equal(again.body.items.find((item) => item.id === identity.id).packed, true);
      const camera = await request(url, { label: '相机' }, token);
      assert.equal(camera.status, 200);
      const duplicate = await request(url, { label: '相 机' }, token);
      assert.equal(duplicate.body.items.length, camera.body.items.length);
      const parallel = await Promise.all([
        request(url, { label: '备用电池' }, token),
        request(url, { label: '存储卡' }, token),
      ]);
      assert.ok(parallel.every((result) => result.status === 200));
      const saved = (await request(url, undefined, token, 'GET')).body.items;
      assert.ok(saved.some((item) => item.label === '备用电池'));
      assert.ok(saved.some((item) => item.label === '存储卡'));
      assert.deepEqual(
        saved.filter((item) => before.some((old) => old.id === item.id)),
        before,
      );
      const afterState = (await request('/trips/' + trip.id + '/state', undefined, token, 'GET'))
        .body;
      assert.deepEqual(afterState.stays, stay.body.items);
      for (const item of saved.filter((item) => !before.some((old) => old.id === item.id)))
        assert.equal(
          (await request(url + '/' + encodeURIComponent(item.id), undefined, token, 'DELETE'))
            .status,
          200,
        );
      assert.deepEqual((await request(url, undefined, token, 'GET')).body.items, before);
      assert.equal(await pendingCount(), pendingBefore);
      assert.equal((await request(url + '/missing', undefined, token, 'DELETE')).status, 404);
      await request(
        '/trips/' +
          trip.id +
          '/stays/' +
          stay.body.items[0].id +
          '?expectedRevision=' +
          stay.body.revision,
        undefined,
        token,
        'DELETE',
      );
    });
    await t.test(
      'edit persists notes and dates, while overlaps, invented coordinates and other cities fail atomically',
      async () => {
        const initialResolves = resolves;
        const changed = await request(
          '/trips/' + trip.id + '/activities/' + activity.id,
          input({ date: '2026-12-02', startTime: '13:00', notes: '改到第二天下午' }),
          token,
          'PATCH',
        );
        assert.equal(changed.status, 200);
        trip = changed.body;
        activity = trip.activities[0];
        assert.equal(resolves, initialResolves);
        assert.equal((await fresh()).activities[0].notes, '改到第二天下午');
        for (const [body, status] of [
          [input({ startTime: '09:00', date: '2026-12-01' }), 422],
          [input({ date: '2026-12-04' }), 400],
          [input({ coordinates: { longitude: 0, latitude: 0 } }), 400],
          [input({ poiId: 'OTHER' }), 400],
          [input({ poiId: 'FAIL' }), 503],
        ]) {
          assert.equal(
            (await request('/trips/' + trip.id + '/activities', body, token)).status,
            status,
          );
          assert.equal((await fresh()).revision, trip.revision);
        }
        const moved = structuredClone(trip.days);
        const item = moved[0].items.shift();
        item.startTime = '13:00';
        moved[1].items.push(item);
        const conflict = await request(
          '/trips/' + trip.id + '/schedule',
          { expectedRevision: trip.revision, days: moved },
          token,
          'PUT',
        );
        assert.equal(conflict.status, 422);
        assert.equal(conflict.body.code, 'ACTIVITY_TIME_CONFLICT');
        assert.deepEqual((await fresh()).days, trip.days);
        assert.equal(
          (
            await request(
              '/trips/' + trip.id + '/activities/' + activity.id,
              input(),
              other.accessToken,
              'PATCH',
            )
          ).status,
          404,
        );
      },
    );
    await t.test(
      'activity completion persists without generating a database scenic footprint',
      async () => {
        const key = `${activity.date}:${activity.id}`;
        const count = async () =>
          Number(
            (
              await pool.query('SELECT count(*) AS n FROM footprint_entries WHERE owner_id=$1', [
                owner.user.id,
              ])
            ).rows[0].n,
          );
        const before = await count();
        const saved = await request(
          '/trips/' + trip.id + '/state',
          { visited: [key] },
          token,
          'PUT',
        );
        assert.equal(saved.status, 200);
        assert.deepEqual(saved.body.visited, [key]);
        assert.deepEqual(saved.body.footprints, {});
        const restored = await request('/trips/' + trip.id + '/state', undefined, token, 'GET');
        assert.deepEqual(restored.body.visited, [key]);
        assert.equal(await count(), before);
        assert.equal(
          (await request('/trips/' + trip.id + '/state', { visited: [] }, token, 'PUT')).status,
          200,
        );
      },
    );
    await t.test(
      'concurrent additions accept one revision and reject stale mutations',
      async () => {
        const result = await Promise.all([
          request('/trips/' + trip.id + '/activities', input({ startTime: '20:00' }), token),
          request('/trips/' + trip.id + '/activities', input({ startTime: '22:00' }), token),
        ]);
        assert.deepEqual(result.map((r) => r.status).sort(), [200, 409]);
        trip = result.find((r) => r.status === 200).body;
        assert.equal(trip.activities.length, 2);
        assert.equal(
          (
            await request(
              '/trips/' +
                trip.id +
                '/activities/' +
                activity.id +
                '?expectedRevision=' +
                (trip.revision - 1),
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
              '/trips/' +
                trip.id +
                '/activities/' +
                activity.id +
                '?expectedRevision=' +
                trip.revision,
              undefined,
              other.accessToken,
              'DELETE',
            )
          ).status,
          404,
        );
      },
    );
    await t.test(
      'curated addition uses database identity without external lookup and preserves activities',
      async () => {
        const before = resolves;
        const added = await request(
          '/trips/' + trip.id + '/scenic-stops',
          { expectedRevision: trip.revision, placeId: places[1].id, date: '2026-12-03' },
          token,
        );
        assert.equal(added.status, 200);
        trip = added.body;
        assert.equal(resolves, before);
        assert.equal(trip.activities.length, 2);
        assert.equal(trip.planningInput.selectedPlaceIds.length, 2);
        assert.equal(
          (
            await request(
              '/trips/' + trip.id + '/scenic-stops',
              { expectedRevision: trip.revision, placeId: randomUUID(), date: '2026-12-03' },
              token,
            )
          ).status,
          400,
        );
        const removed = await request(
          '/trips/' +
            trip.id +
            '/scenic-stops/' +
            places[1].id +
            '?expectedRevision=' +
            trip.revision,
          undefined,
          token,
          'DELETE',
        );
        assert.equal(removed.status, 200);
        trip = removed.body;
        assert.equal(trip.activities.length, 2);
      },
    );
    await t.test(
      'removal is persistent and deleting a trip cascades only its own activities',
      async () => {
        let result = await request(
          '/trips/' + trip.id + '/activities/' + activity.id + '?expectedRevision=' + trip.revision,
          undefined,
          token,
          'DELETE',
        );
        assert.equal(result.status, 200);
        trip = result.body;
        assert.equal((await fresh()).activities.length, 1);
        const response = await fetch(
          base + '/api/trips/' + trip.id + '?expectedRevision=' + trip.revision,
          { method: 'DELETE', headers: { Authorization: 'Bearer ' + token } },
        );
        assert.equal(response.status, 204);
        assert.equal(
          Number(
            (
              await pool.query('SELECT count(*) AS n FROM trip_activities WHERE trip_id=$1', [
                trip.id,
              ])
            ).rows[0].n,
          ),
          0,
        );
        trip = await plan();
        result = await request('/trips/' + trip.id + '/activities', input(), token);
        assert.equal(result.status, 200);
        trip = result.body;
        result = await request(
          '/trips/' + trip.id,
          { expectedRevision: trip.revision, planningInput: { pace: 'intensive' } },
          token,
          'PATCH',
        );
        assert.equal(result.status, 409);
        result = await request(
          '/trips/' + trip.id,
          {
            expectedRevision: trip.revision,
            planningInput: { pace: 'intensive' },
            acknowledgeScheduleReset: true,
          },
          token,
          'PATCH',
        );
        assert.equal(result.status, 200);
        trip = result.body;
        assert.equal(trip.status, 'draft');
        assert.deepEqual(trip.activities, []);
        assert.equal(
          (await request('/trips/' + trip.id + '/activities', input(), token)).status,
          422,
        );
      },
    );
  },
);
