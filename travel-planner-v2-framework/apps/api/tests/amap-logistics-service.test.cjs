const test = require('node:test');
const assert = require('node:assert/strict');
const { TripLogisticsService } = require('../dist/trips/trip-logistics.service');
const { readBConfig } = require('../dist/b/config');
const { ApiError } = require('../dist/common/api-error');
const hotel = {
  id: 'hotel',
  name: '酒店',
  address: '酒店地址',
  checkInDate: '2026-12-11',
  checkOutDate: '2026-12-12',
  location: { longitude: 116.5, latitude: 39.9 },
};
const a = {
  id: 'a',
  cityId: 'city',
  name: '景点A',
  suggestedDurationMinutes: 60,
  categories: [],
  coordinates: { longitude: 116.4, latitude: 39.9, coordinateSystem: 'GCJ-02' },
};
const b = { ...a, id: 'b', name: '景点B', coordinates: { ...a.coordinates, longitude: 116.42 } };
const trip = () => ({
  id: 'trip',
  ownerId: 'owner',
  status: 'planned',
  days: [],
  activities: [],
  planningInput: {
    cityId: 'city',
    startDate: '2026-12-11',
    endDate: '2026-12-11',
    pace: 'standard',
    selectedPlaceIds: ['a', 'b'],
    transportMode: 'transit',
  },
});
function fixture(fail) {
  const calls = [];
  const service = new TripLogisticsService(
    { query: async () => ({ rows: [{ state: { stays: [hotel], staysRevision: 1 } }] }) },
    { list: async () => ({ items: [] }) },
    {
      route: async (from, to, mode, city) => {
        calls.push({ from, to, mode, city });
        if (fail === 'throw') throw Error('Provider offline');
        if (fail === 'rate')
          throw new ApiError('AMAP_RATE_LIMITED', '高德请求频率超限', 503, {
            providerCode: '10021',
          });
        return {
          source: fail === 'estimate' ? 'estimate' : 'provider',
          durationMinutes: from.longitude === 116.5 ? 20 : to.longitude === 116.5 ? 40 : 10,
          warnings: [],
        };
      },
    },
    { getRouteCityCode: async () => '010' },
    { values: readBConfig({}) },
  );
  return { service, calls };
}
test('重排采用高德耗时，首末段详情复用有向缓存并传递公交城市', async () => {
  const { service, calls } = fixture();
  const result = await service.replan(trip(), [a, b]);
  assert.equal(result.days[0].items[0].startTime, '09:20');
  assert.equal(result.days[0].items[1].travelTimeSource, 'provider');
  const details = await service.details(result, [a, b]);
  assert.equal(details.days[0].firstTransferMinutes, 20);
  assert.equal(details.days[0].firstTransferSource, 'provider');
  assert.equal(details.days[0].returnTransferMinutes, 40);
  assert.equal(details.days[0].returnHotel.id, 'hotel');
  assert.equal(details.days[0].travelComplete, true);
  assert.equal(details.days[0].totalTravelMinutes, 70);
  assert.deepEqual(details.days[0].conflicts, []);
  const count = calls.length;
  await service.details(result, [a, b]);
  assert.equal(calls.length, count);
  assert.ok(calls.every((c) => c.mode === 'transit' && c.city === '010'));
  assert.ok(
    calls.some((c) => c.from.longitude === 116.5) && calls.some((c) => c.to.longitude === 116.5),
  );
});
test('快速排程只查实际采用的酒店首末段与站间，不为可选排列发出额外请求', async () => {
  const { service, calls } = fixture();
  const result = await service.replan(trip(), [a, b]);
  assert.equal(result.days[0].items.length, 2);
  assert.equal(calls.length, 3);
});
test('自由模式首站06点游览可从酒店提前出发，编辑时长不产生虚假的接驳冲突', async () => {
  const { service } = fixture();
  const t = trip();
  t.planningInput.scheduleMode = 'free';
  t.planningInput.selectedPlaceIds = ['a'];
  t.days = [
    {
      date: '2026-12-11',
      items: [
        {
          placeId: 'a',
          position: 0,
          startTime: '06:00',
          durationMinutes: 20,
          travelMinutesFromPrevious: 0,
          travelTimeSource: 'none',
        },
      ],
    },
  ];
  const details = await service.details(t, [a, b]);
  assert.deepEqual(details.days[0].conflicts, []);
  await service.assertFits(t, [a, b], { requireVerified: true });
});
test('高德离线或仅返回估算时拒绝重排，保留输入和原安排', async () => {
  for (const failure of ['throw', 'estimate']) {
    const { service } = fixture(failure),
      input = trip(),
      before = structuredClone(input);
    await assert.rejects(service.replan(input, [a, b]), (e) => e.getStatus() === 503);
    assert.deepEqual(input, before);
  }
});
test('重排保留高德限频原因，不把10021笼统显示为没有路线', async () => {
  const { service } = fixture('rate');
  await assert.rejects(
    service.replan(trip(), [a, b]),
    (error) => error.code === 'AMAP_RATE_LIMITED' && error.details.providerCode === '10021',
  );
});
test('真实回程超出当天预算时显示冲突', async () => {
  const { service } = fixture();
  const t = trip();
  t.days = [
    {
      date: '2026-12-11',
      items: [
        { placeId: 'a', startTime: '17:00', durationMinutes: 60, travelMinutesFromPrevious: 0 },
      ],
    },
  ];
  const details = await service.details(t, [a, b]);
  assert.ok(details.days[0].conflicts.some((x) => x.includes('返回酒店')));
  assert.equal(details.days[0].returnArrivalTime, '18:40');
  assert.equal(details.days[0].legs.find((leg) => leg.kind === 'return').shortfallMinutes, 40);
});

test('发布已核实方案时拒绝缺失路线，不能仅因没有时间冲突就当作核实成功', async () => {
  const { service } = fixture('throw');
  const value = trip();
  value.days = [
    {
      date: '2026-12-11',
      items: [
        { placeId: 'a', startTime: '10:00', durationMinutes: 60, travelMinutesFromPrevious: 0 },
      ],
    },
  ];
  await assert.rejects(
    service.assertFits(value, [a, b], { requireVerified: true }),
    (error) => error.code === 'ROUTE_UNVERIFIED',
  );
});

function atNine() {
  const t = trip();
  t.days = [
    {
      date: t.planningInput.startDate,
      items: [
        { placeId: 'a', startTime: '09:00', durationMinutes: 60, travelMinutesFromPrevious: 0 },
      ],
    },
  ];
  return t;
}
test('酒店接驳可以提前，但不会越过到站缓冲', async () => {
  const { service } = fixture(),
    t = atNine();
  const day = (await service.details(t, [a])).days[0];
  assert.deepEqual(day.conflicts, []);
  assert.equal(day.hotelDepartureTime, '08:40');
  const arrival = { role: 'arrival', arrivalAt: '2026-12-11T08:40:00+08:00', bufferMinutes: 15 };
  const blocked = (
    await service.details(t, [a], { context: { stays: [hotel], tickets: [arrival] } })
  ).days[0];
  assert.equal(blocked.hotelDepartureTime, undefined);
  assert.equal(blocked.legs[0].shortfallMinutes, 15);
  assert.match(blocked.conflicts[0], /还差 15 分钟/);
});
test('接驳可以提前完成，不能跨越车票占用区间', async () => {
  const { service } = fixture(),
    t = atNine();
  const transfer = {
    role: 'transfer',
    departureAt: '2026-12-11T08:30:00+08:00',
    arrivalAt: '2026-12-11T08:55:00+08:00',
    bufferMinutes: 0,
  };
  const day = (await service.details(t, [a], { context: { stays: [hotel], tickets: [transfer] } }))
    .days[0];
  assert.equal(day.hotelDepartureTime, '08:10');
  assert.deepEqual(day.conflicts, []);
});
test('晚餐后允许返店，不能错过返程票', async () => {
  const { service } = fixture(),
    t = atNine();
  t.activities = [
    {
      date: t.days[0].date,
      title: '晚餐',
      id: 'meal',
      startTime: '19:00',
      durationMinutes: 60,
      coordinates: b.coordinates,
    },
  ];
  const day = (await service.details(t, [a])).days[0];
  assert.equal(day.returnArrivalTime, '20:40');
  assert.deepEqual(day.conflicts, []);
  const ticket = { role: 'departure', departureAt: '2026-12-11T20:45:00+08:00', bufferMinutes: 15 };
  const blocked = (
    await service.details(t, [a], { context: { stays: [hotel], tickets: [ticket] } })
  ).days[0];
  assert.equal(blocked.legs.at(-1).shortfallMinutes, 10);
  assert.match(blocked.conflicts[0], /返回酒店/);
});
test('单日修正不会被其他日期的冲突阻止，全程验证仍检查全部日期', async () => {
  const { service } = fixture(),
    t = atNine();
  t.planningInput.endDate = '2026-12-12';
  t.days.push({
    date: '2026-12-12',
    items: [{ placeId: 'b', startTime: '07:00', durationMinutes: 30 }],
  });
  await service.assertFits(t, [a, b], { editedDates: new Set(['2026-12-11']) });
  await assert.rejects(service.assertFits(t, [a, b]), (e) => e.code === 'LOGISTICS_CONFLICT');
});
