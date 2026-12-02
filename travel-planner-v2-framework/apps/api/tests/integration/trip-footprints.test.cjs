require('reflect-metadata');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Pool } = require('pg');
const { createApp } = require('../../dist/app');
const { AmapLocationService } = require('../../dist/footprints/amap-location.service');
const databaseUrl = process.env.TRIP_TEST_DATABASE_URL;

/** 与业务一致：按 Asia/Shanghai 取“今天”，用于构造昨天/今天/明天。 */
function shanghaiDate(offsetDays = 0) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(Date.now() + offsetDays * 86_400_000));
  const get = (type) => parts.find((part) => part.type === type).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

test('trip footprints sync over real HTTP/PostgreSQL', { skip: !databaseUrl }, async (t) => {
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
    AUTH_TOKEN_SECRET: 'trip-footprint-integration-only-secret-32bytes',
    AMAP_WEB_SERVICE_KEY: '',
    B_LLM_ENABLED: 'false',
  });
  app = await createApp({ logger: false, abortOnError: false });
  const { FootprintsModule } = require('../../dist/footprints/footprints.module');
  const amap = app.select(FootprintsModule).get(AmapLocationService, { strict: true });

  const city = (
    await pool.query(
      `SELECT city_id, count(*) AS n FROM places
          GROUP BY city_id HAVING count(*) >= 4
          ORDER BY n DESC, city_id LIMIT 1`,
    )
  ).rows[0];
  assert.ok(city, '需要至少一个城市有 4 个目录景点；请先执行迁移');
  const cityId = city.city_id;
  const cityInfo = (
    await pool.query(
      `SELECT c.name AS city_name, c.adcode AS city_adcode,
                s.name AS province_name, s.adcode AS province_adcode
           FROM destinations c LEFT JOIN destinations s ON s.id = c.parent_id
          WHERE c.id = $1`,
      [cityId],
    )
  ).rows[0];
  const places = (
    await pool.query(
      `SELECT id, name, address, longitude, latitude FROM places
          WHERE city_id = $1 ORDER BY id LIMIT 4`,
      [cityId],
    )
  ).rows;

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
  async function register(displayName) {
    const email = randomUUID() + '@trip-footprint.invalid';
    accounts.push(email);
    const verification = await request('/auth/code', {
      channel: 'email',
      target: email,
      purpose: 'register',
    });
    assert.equal(verification.status, 200);
    const result = await request('/auth/register', {
      email,
      password: 'Strong-Travel-Password-2026',
      displayName,
      code: verification.body.developmentCode,
    });
    assert.equal(result.status, 201);
    return result.body;
  }

  const owner = await register('足迹关联');
  const other = await register('其他用户');
  const token = owner.accessToken;

  const day1 = shanghaiDate(-1);
  const day2 = shanghaiDate(0);
  const day3 = shanghaiDate(1);

  // 直接写入已规划的行程：日期固定为昨天/今天/明天，避免推荐引擎按当前时钟取日期。
  const trip = (
    await pool.query(
      `INSERT INTO trips
           (owner_id, title, city_id, revision, status, start_date, end_date,
            themes, pace, transport_mode)
         VALUES ($1, $2, $3, 1, 'planned', $4, $5, '[]'::jsonb, 'standard', 'walking')
         RETURNING id, revision`,
      [owner.user.id, '足迹关联测试', cityId, day1, day3],
    )
  ).rows[0];
  for (const [position, place] of places.entries()) {
    await pool.query(
      'INSERT INTO trip_selections (trip_id, city_id, place_id, position) VALUES ($1,$2,$3,$4)',
      [trip.id, cityId, place.id, position],
    );
  }
  for (const date of [day1, day2, day3]) {
    await pool.query('INSERT INTO trip_days (trip_id, date) VALUES ($1, $2)', [trip.id, date]);
  }
  const items = [
    [day1, places[0], '09:00'],
    [day1, places[1], '13:00'],
    [day2, places[2], '09:00'],
    [day3, places[3], '09:00'],
  ];
  for (const [position, [date, place, startTime]] of items.entries()) {
    await pool.query(
      `INSERT INTO trip_items
           (trip_id, date, place_id, position, start_time, duration_minutes,
            travel_minutes_from_previous, travel_time_source, reason)
         VALUES ($1,$2,$3,$4,$5,60,0,'none','测试排程')`,
      [trip.id, date, place.id, position, startTime],
    );
  }

  amap.resolve = async (_longitude, _latitude, _system, poiId) => ({
    poiId,
    placeName: '夜游码头',
    placeAddress: '湖边路',
    longitude: 120.16,
    latitude: 30.25,
    coordinateSystem: 'GCJ-02',
    cityAdcode: cityInfo.city_adcode,
    cityName: cityInfo.city_name,
    provinceName: cityInfo.province_name,
    provinceAdcode: cityInfo.province_adcode,
  });

  let added = await request(
    '/trips/' + trip.id + '/activities',
    {
      expectedRevision: trip.revision,
      title: '夜游',
      notes: '',
      date: day2,
      startTime: '20:00',
      durationMinutes: 60,
      poiId: 'POI_TRIP_FOOTPRINT',
    },
    token,
  );
  assert.equal(added.status, 200);
  assert.equal(added.body.activities[0].poiId, 'POI_TRIP_FOOTPRINT');

  // 先手动记一条同景点同日期的足迹，验证“重复关联”只认领不新建。
  const manual = await request(
    '/visited-places',
    { placeId: places[0].id, visitedOn: day1 },
    token,
  );
  assert.equal(manual.status, 201);

  await t.test('overview separates linked, adoptable, new, and future stops', async () => {
    const result = await request('/trips/' + trip.id + '/footprints', undefined, token, 'GET');
    assert.equal(result.status, 200);
    assert.equal(result.body.total, 5);
    assert.equal(result.body.linked, 0);
    assert.equal(result.body.existing, 1);
    assert.equal(result.body.create, 3);
    assert.equal(result.body.future, 1);
    assert.equal(result.body.missing, 0);
    const states = result.body.stops.map((stop) => [stop.kind, stop.name, stop.state]);
    assert.deepEqual(states, [
      ['place', places[0].name, 'existing'],
      ['place', places[1].name, 'create'],
      ['place', places[2].name, 'create'],
      ['place', places[3].name, 'future'],
      ['activity', '夜游码头', 'create'],
    ]);
    assert.equal(
      (await request('/trips/' + trip.id + '/footprints', undefined, other.accessToken, 'GET'))
        .status,
      404,
    );
    assert.equal(
      (await request('/trips/' + trip.id + '/footprints', undefined, undefined, 'GET')).status,
      401,
    );
  });

  await t.test('sync creates footprints, adopts the duplicate, and lights the city', async () => {
    const result = await request('/trips/' + trip.id + '/footprints', undefined, token);
    assert.equal(result.status, 200);
    assert.equal(result.body.created, 3);
    assert.equal(result.body.linkedExisting, 1);
    assert.equal(result.body.alreadyLinked, 0);
    assert.equal(result.body.future, 1);
    assert.equal(result.body.linked, 4);
    assert.deepEqual(
      result.body.stops.map((stop) => stop.state),
      ['linked', 'linked', 'linked', 'future', 'linked'],
    );

    const entries = await pool.query(
      `SELECT catalog_place_id, poi_id, city_adcode, province_adcode, recorded_on::text AS recorded_on
           FROM footprint_entries WHERE owner_id = $1`,
      [owner.user.id],
    );
    assert.equal(entries.rowCount, 4);
    for (const row of entries.rows) {
      assert.equal(row.city_adcode, cityInfo.city_adcode);
      assert.equal(row.province_adcode, cityInfo.province_adcode);
    }
    const duplicate = entries.rows.filter((row) => row.catalog_place_id === places[0].id);
    assert.equal(duplicate.length, 1, '同景点同日期不能重复建足迹');
    const activity = entries.rows.find((row) => row.poi_id === 'POI_TRIP_FOOTPRINT');
    assert.ok(activity, '活动站点应生成带 poi_id 的足迹');
    assert.equal(activity.catalog_place_id, null);

    const links = await pool.query(
      'SELECT count(*) AS n FROM trip_footprint_links WHERE trip_id = $1 AND owner_id = $2',
      [trip.id, owner.user.id],
    );
    assert.equal(Number(links.rows[0].n), 4);

    const map = await request('/footprints/map?includeLocations=true', undefined, token, 'GET');
    assert.equal(map.status, 200);
    const mappedIds = new Set(map.body.locations.flatMap((item) => item.entryIds ?? []));
    assert.equal(mappedIds.size, 4, '四条足迹都应出现在地图数据里');
    assert.ok(
      map.body.provinces.some((item) => item.provinceAdcode === cityInfo.province_adcode),
      '足迹必须带省行政区才能点亮省份',
    );
    const provinceView = await request(
      '/footprints/map?provinceAdcode=' + cityInfo.province_adcode,
      undefined,
      token,
      'GET',
    );
    assert.equal(provinceView.status, 200);
    assert.ok(
      provinceView.body.cities.some((item) => item.cityAdcode === cityInfo.city_adcode),
      '足迹必须带市行政区才能点亮城市',
    );
  });

  await t.test('sync is idempotent', async () => {
    const result = await request('/trips/' + trip.id + '/footprints', undefined, token);
    assert.equal(result.status, 200);
    assert.equal(result.body.created, 0);
    assert.equal(result.body.linkedExisting, 0);
    assert.equal(result.body.alreadyLinked, 4);
    assert.equal(result.body.future, 1);
    const count = await pool.query(
      'SELECT count(*) AS n FROM footprint_entries WHERE owner_id = $1',
      [owner.user.id],
    );
    assert.equal(Number(count.rows[0].n), 4);
  });

  await t.test('draft trips cannot be linked', async () => {
    const draft = await request('/trips', { title: '草稿', cityId }, token);
    assert.equal(draft.status, 201);
    const result = await request('/trips/' + draft.body.id + '/footprints', undefined, token);
    assert.equal(result.status, 422);
    assert.equal(result.body.code, 'INVALID_SCHEDULE');
  });

  await t.test(
    'deleting a footprint removes its link; deleting the trip keeps footprints',
    async () => {
      const moved = await pool.query(
        'SELECT id FROM footprint_entries WHERE owner_id = $1 AND catalog_place_id = $2',
        [owner.user.id, places[1].id],
      );
      const removed = await request('/footprints/' + moved.rows[0].id, undefined, token, 'DELETE');
      assert.equal(removed.status, 204);
      const linksAfterDelete = await pool.query(
        'SELECT count(*) AS n FROM trip_footprint_links WHERE trip_id = $1',
        [trip.id],
      );
      assert.equal(Number(linksAfterDelete.rows[0].n), 3);

      const fresh = await request('/trips/' + trip.id, undefined, token, 'GET');
      const deleted = await request(
        '/trips/' + trip.id + '?expectedRevision=' + fresh.body.revision,
        undefined,
        token,
        'DELETE',
      );
      assert.equal(deleted.status, 204);
      const links = await pool.query(
        'SELECT count(*) AS n FROM trip_footprint_links WHERE trip_id = $1',
        [trip.id],
      );
      assert.equal(Number(links.rows[0].n), 0, '行程删除只删关联');
      const entries = await pool.query(
        'SELECT count(*) AS n FROM footprint_entries WHERE owner_id = $1',
        [owner.user.id],
      );
      assert.equal(Number(entries.rows[0].n), 3, '足迹必须保留');
    },
  );
});
