require('reflect-metadata');
const test = require('node:test');
const assert = require('node:assert/strict');
const { Module } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { TripsController } = require('../dist/trips/trips.controller');
const { TripCoversService } = require('../dist/trips/trip-covers.service');
const { TripsService } = require('../dist/trips/trips.service');
const { TripStateService } = require('../dist/trips/trip-state.service');
const { TripChatContextService } = require('../dist/trips/trip-chat-context.service');
const { TripRepository } = require('../dist/trips/trip.repository');
const { PlacesRepository } = require('../dist/places/places.repository');
const { DatabaseService } = require('../dist/database/database.service');
const { AuthGuard } = require('../dist/auth/auth.guard');
const { AuthService } = require('../dist/auth/auth.service');
const { ApiExceptionFilter } = require('../dist/common/api-exception.filter');

const cityId = '11000000-0000-4000-8000-000000000001';
const placeId = '11000000-0000-4000-8001-000000000001';
function fixture(ownerId, id, overrides = {}) {
  return {
    id,
    ownerId,
    title: '北京之旅',
    status: 'planned',
    revision: 3,
    planningInput: {
      cityId,
      startDate: '2026-12-01',
      endDate: '2026-12-02',
      themes: ['history'],
      pace: 'standard',
      transportMode: 'transit',
      selectedPlaceIds: [placeId],
    },
    days: [
      {
        date: '2026-12-01',
        items: [
          {
            placeId,
            position: 0,
            startTime: '09:00',
            durationMinutes: 180,
            travelMinutesFromPrevious: 0,
            travelTimeSource: 'none',
            reason: '历史文化',
          },
        ],
      },
    ],
    activities: [
      {
        id: 'activity-1',
        title: '午餐',
        notes: '清淡一些',
        date: '2026-12-01',
        startTime: '12:30',
        durationMinutes: 60,
        poiId: 'TEST_POI',
        placeName: '测试餐厅',
        address: '测试地址',
        source: 'amap',
        coordinates: { longitude: 116.4, latitude: 39.9, coordinateSystem: 'GCJ-02' },
      },
    ],
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

test('对话行程接口：真实 HTTP 路由、鉴权、用户隔离、分页、资料补全及只读行为', async (t) => {
  const trips = [fixture('alice', 'alice-trip'), fixture('bob', 'bob-trip')];
  const before = structuredClone(trips);
  const reads = [];
  const repository = {
    async list(owner, page, pageSize) {
      reads.push(owner);
      const owned = trips.filter((trip) => trip.ownerId === owner);
      return {
        items: owned.slice((page - 1) * pageSize, page * pageSize),
        page,
        pageSize,
        total: owned.length,
      };
    },
  };
  class Root {}
  Module({
    controllers: [TripsController],
    providers: [
      AuthGuard,
      TripChatContextService,
      {
        provide: AuthService,
        useValue: {
          verifyAccessToken: async (token) =>
            ['alice', 'bob', 'empty'].includes(token) ? token : null,
        },
      },
      { provide: TripCoversService, useValue: {} },
      { provide: TripsService, useValue: {} },
      { provide: TripStateService, useValue: {} },
      { provide: TripRepository, useValue: repository },
      { provide: DatabaseService, useValue: { query: async () => ({ rows: [] }) } },
      {
        provide: PlacesRepository,
        useValue: {
          getCities: async () => [{ id: cityId, name: '北京', timeZone: 'Asia/Shanghai' }],
          getPlaces: async () => [
            { id: placeId, cityId, name: '故宫博物院', address: '北京市东城区景山前街4号' },
          ],
        },
      },
    ],
  })(Root);
  const app = await NestFactory.create(Root, { logger: false, abortOnError: false });
  t.after(() => app.close());
  app.setGlobalPrefix('api');
  app.useGlobalFilters(new ApiExceptionFilter());
  await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${app.getHttpServer().address().port}/api/trips/chat-context`;
  const request = (token, query = '', extra = {}) =>
    fetch(base + query, {
      headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...extra },
    });

  await t.test('未登录、伪造及失效凭证不读取仓库', async () => {
    for (const token of [undefined, 'forged', 'expired']) {
      const response = await request(token, '', { 'x-user-id': 'alice' });
      assert.equal(response.status, 401);
      assert.equal((await response.json()).code, 'UNAUTHENTICATED');
    }
    assert.deepEqual(reads, []);
  });
  await t.test('返回已登录用户的名称、日期、景点和安排，不回传 ownerId', async () => {
    for (const owner of ['alice', 'bob']) {
      const response = await request(owner);
      assert.equal(response.status, 200); // 同时验证固定路由未落入 :id UUID 校验。
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
      const body = await response.json();
      assert.equal(body.total, 1);
      assert.equal(body.items.length, 1);
      const trip = body.items[0];
      assert.equal(trip.id, owner + '-trip');
      assert.equal(trip.ownerId, undefined);
      assert.equal(trip.city.name, '北京');
      assert.equal(trip.startDate, '2026-12-01');
      assert.equal(trip.endDate, '2026-12-02');
      assert.equal(trip.timeZone, 'Asia/Shanghai');
      assert.equal(trip.selectedPlaces[0].name, '故宫博物院');
      assert.equal(trip.selectedPlaces[0].available, true);
      assert.equal(trip.days[0].items[0].place.address, '北京市东城区景山前街4号');
      assert.equal(trip.days[0].items[0].startTime, '09:00');
      assert.equal(trip.days[0].items[0].durationMinutes, 180);
      assert.equal(trip.activities[0].startTime, '12:30');
    }
  });
  await t.test('空账号、超出末页都返回空数组，并保留分页总数', async () => {
    const empty = await request('empty');
    assert.deepEqual(await empty.json(), { items: [], page: 1, pageSize: 20, total: 0 });
    const next = await request('alice', '?page=2&pageSize=1');
    assert.deepEqual(await next.json(), { items: [], page: 2, pageSize: 1, total: 1 });
  });
  await t.test('拒绝客户端指定用户及不合法分页', async () => {
    const readCount = reads.length;
    for (const query of [
      '?ownerId=bob',
      '?userId=bob',
      '?page=0',
      '?pageSize=101',
      '?pageSize=1&pageSize=2',
      '?page=1.2',
      '?page=1000001',
    ]) {
      const response = await request('alice', query);
      assert.equal(response.status, 400, query);
      assert.equal((await response.json()).code, 'VALIDATION_ERROR');
    }
    assert.equal(reads.length, readCount);
    assert.deepEqual(trips, before);
  });
});

test('草稿、缺失景点与跨城市目录记录仍可读取，不虚构名称或修改原安排', async () => {
  const current = fixture('alice', 'trip');
  const item = current.days[0].items[0];
  current.days[0].items = [{ ...item, position: 1, placeId: 'missing' }, item];
  const draft = fixture('alice', 'draft', {
    status: 'draft',
    planningInput: { ...current.planningInput, startDate: null, endDate: null },
    days: [],
    activities: undefined,
  });
  const originals = structuredClone([current, draft]);
  const service = new TripChatContextService(
    {
      list: async () => ({ items: [current, draft], page: 1, pageSize: 20, total: 2 }),
    },
    {
      getCities: async () => [],
      getPlaces: async () => [
        { id: placeId, cityId: 'other-city', name: '不应引用', address: '不应引用' },
      ],
    },
    { query: async () => ({ rows: [] }) },
  );
  const result = await service.list('alice', 1, 20);
  assert.equal(result.items[0].city.name, null);
  assert.deepEqual(result.items[0].selectedPlaces[0], {
    id: placeId,
    name: null,
    address: null,
    available: false,
  });
  assert.deepEqual(
    result.items[0].days[0].items.map((entry) => entry.position),
    [0, 1],
  );
  assert.equal(result.items[0].days[0].items[1].place.available, false);
  assert.equal(result.items[1].startDate, null);
  assert.deepEqual(result.items[1].days, []);
  assert.deepEqual(result.items[1].activities, []);
  assert.deepEqual([current, draft], originals);
});
