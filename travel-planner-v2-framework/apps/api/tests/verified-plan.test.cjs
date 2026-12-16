const test = require('node:test');
const assert = require('node:assert/strict');
const {
  TripPreparationService,
  preparationFingerprint,
} = require('../dist/trips/trip-preparation.service');
const { GeoService } = require('../dist/integrations/amap/geo.service');
const { AmapRouteCacheStore } = require('../dist/integrations/amap/route-cache.store');

const point = (longitude) => ({ longitude, latitude: 39.9, coordinateSystem: 'GCJ-02' });
test('路线持久化跨服务实例复用，保留原核实时间与有效期，有向端点不混用', async () => {
  const rows = new Map();
  const db = {
    query: async (sql, args) => {
      if (sql.startsWith('INSERT')) {
        rows.set(args[0], {
          route: JSON.parse(args[1]),
          queried_at: new Date(args[2]),
          expires_at: new Date(args[3]),
        });
        return { rows: [] };
      }
      const row = args && rows.get(args[0]);
      return { rows: row && row.expires_at.getTime() > Date.now() ? [row] : [] };
    },
  };
  const store = new AmapRouteCacheStore(db);
  let calls = 0;
  const client = {
    routeDetails: async () => {
      calls++;
      return {
        durationMinutes: 12,
        paths: [
          [
            [116.4, 39.9],
            [116.5, 39.9],
          ],
        ],
      };
    },
  };
  const first = await new GeoService(client, {}, store).route(
    point(116.4),
    point(116.5),
    'driving',
    undefined,
    undefined,
    true,
  );
  const second = await new GeoService(client, {}, new AmapRouteCacheStore(db)).route(
    point(116.4),
    point(116.5),
    'driving',
    undefined,
    undefined,
    true,
  );
  assert.deepEqual(second, first);
  assert.equal(calls, 1);
  assert.equal(Date.parse(second.validUntil) - Date.parse(second.verifiedAt), 300000);
  await new GeoService(client, {}, store).route(point(116.5), point(116.4), 'driving');
  assert.equal(calls, 2);
  assert.equal(rows.size, 2);
  for (const row of rows.values()) row.expires_at = new Date(Date.now() - 1);
  await new GeoService(client, {}, store).route(point(116.4), point(116.5), 'driving');
  assert.equal(calls, 3, '过期缓存不得作为已核实结果复用');
  const before = rows.size;
  await store.put('estimate', {
    source: 'estimate',
    durationMinutes: 5,
    verifiedAt: first.verifiedAt,
    validUntil: first.validUntil,
  });
  assert.equal(rows.size, before, '估算不能写入真实路线缓存');
});

function fixture() {
  let current = {
    id: 'trip',
    ownerId: 'owner',
    title: '测试',
    revision: 1,
    status: 'planned',
    activities: [],
    planningInput: {
      cityId: 'city',
      startDate: '2026-12-11',
      endDate: '2026-12-11',
      themes: [],
      pace: 'standard',
      transportMode: 'driving',
      selectedPlaceIds: ['a'],
    },
    days: [
      {
        date: '2026-12-11',
        items: [
          {
            placeId: 'a',
            position: 0,
            startTime: '09:00',
            durationMinutes: 60,
            travelMinutesFromPrevious: 0,
            travelTimeSource: 'none',
            reason: '旧安排',
          },
        ],
      },
    ],
  };
  const places = [
    {
      id: 'a',
      cityId: 'city',
      coordinates: point(116.4),
      suggestedDurationMinutes: 60,
      categories: [],
    },
  ];
  const context = { stays: [], tickets: [] };
  let saved,
    routeCalls = 0;
  const repository = {
    get: async () => structuredClone(current),
    mutate: async (owner, id, version, update) => {
      assert.equal(owner, current.ownerId);
      assert.equal(id, current.id);
      assert.equal(version, current.revision);
      const next = await update(structuredClone(current));
      current = { ...next, revision: current.revision + 1 };
      return structuredClone(current);
    },
  };
  const db = {
    query: async (sql, args) => {
      if (sql.startsWith('INSERT')) {
        saved = {
          id: args[0],
          trip_id: args[1],
          owner_id: args[2],
          fingerprint: args[3],
          plan: JSON.parse(args[4]),
          prepared_at: args[5],
          expires_at: args[6],
        };
        return { rows: [saved] };
      }
      if (sql.startsWith('DELETE')) return { rows: [] };
      const match =
        saved &&
        (sql.includes('fingerprint=$3')
          ? args[0] === saved.owner_id &&
            args[1] === saved.trip_id &&
            args[2] === saved.fingerprint &&
            saved.expires_at.getTime() > Date.now() + 1000
          : args[0] === saved.id && args[1] === saved.trip_id && args[2] === saved.owner_id);
      return { rows: match ? [saved] : [] };
    },
  };
  const logistics = {
    constraints: async () => structuredClone(context),
    replan: async (trip, catalog, options) => {
      routeCalls++;
      options.onRouteValidity(Date.now() + 20000);
      const next = structuredClone(trip);
      next.days[0].items[0].startTime = '10:00';
      return next;
    },
    assertFits: async () => {},
  };
  const service = new TripPreparationService(
    repository,
    { getCityPlaces: async () => structuredClone(places) },
    logistics,
    db,
  );
  return {
    service,
    places,
    context,
    current: () => structuredClone(current),
    saved: () => saved,
    routeCalls: () => routeCalls,
  };
}
test('预核实保存服务端快照，不改正式安排，最终提交不重新查路并采用最早路线有效期', async () => {
  const f = fixture(),
    before = f.current();
  const receipt = await f.service.prepare('owner', 'trip', 1);
  assert.deepEqual(f.current(), before);
  assert.ok(Date.parse(receipt.validUntil) < Date.now() + 21000);
  assert.equal((await f.service.prepare('owner', 'trip', 1)).id, receipt.id);
  assert.equal(f.routeCalls(), 1);
  const next = await f.service.apply('owner', 'trip', receipt.id, 1);
  assert.equal(next.days[0].items[0].startTime, '10:00');
  assert.equal(next.revision, 2);
  assert.equal(f.routeCalls(), 1);
});
test('已核实快照拒绝跨用户、过期、酒店/活动/交通票/景点数据变化，失败不改原行程', async () => {
  for (const kind of ['owner', 'expiry', 'hotel', 'ticket', 'catalog']) {
    const f = fixture(),
      before = f.current();
    const receipt = await f.service.prepare('owner', 'trip', 1);
    if (kind === 'expiry') f.saved().expires_at = new Date(Date.now() - 1);
    if (kind === 'hotel') f.context.stays.push({ name: '新酒店', location: point(116.5) });
    if (kind === 'ticket') f.context.tickets.push({ departureAt: '2026-12-11T10:00:00+08:00' });
    if (kind === 'catalog') f.places[0].coordinates.longitude += 0.1;
    await assert.rejects(
      f.service.apply(kind === 'owner' ? 'other' : 'owner', 'trip', receipt.id, 1),
      (error) => error.getStatus() === (kind === 'owner' ? 404 : kind === 'expiry' ? 410 : 409),
    );
    assert.deepEqual(f.current(), before);
  }
  const f = fixture(),
    trip = f.current();
  const original = preparationFingerprint(trip, f.places, f.context);
  trip.activities.push({ id: 'fixed', startTime: '10:00' });
  assert.notEqual(preparationFingerprint(trip, f.places, f.context), original);
});
