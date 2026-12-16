const test = require('node:test');
const assert = require('node:assert/strict');
const {
  fitAmapDay,
  bestAmapDay,
  planAmapDays,
  hotelForNight,
} = require('../dist/trips/amap-day-planner');
const { ApiError } = require('../dist/common/api-error');
const { dayWindows } = require('@travel/shared/trip-logistics');
const place = (id) => ({
  id,
  name: id,
  cityId: 'city',
  suggestedDurationMinutes: 60,
  categories: [],
  coordinates: { longitude: 116.4, latitude: 39.9, coordinateSystem: 'GCJ-02' },
});
const a = place('a'),
  b = place('b');
const hotel = {
  id: 'hotel',
  name: '酒店',
  checkInDate: '2026-12-11',
  checkOutDate: '2026-12-13',
  location: { longitude: 116.5, latitude: 39.9 },
};
function trip() {
  return {
    planningInput: {
      startDate: '2026-12-11',
      endDate: '2026-12-12',
      selectedPlaceIds: ['a', 'b'],
      pace: 'standard',
      transportMode: 'driving',
    },
    days: [],
    activities: [],
  };
}
const route = (from, to) => ({
  durationMinutes: from.id.startsWith('hotel:') ? 20 : to.id.startsWith('hotel:') ? 40 : 10,
  source: 'provider',
  warnings: [],
});
test('自由安排保留自定义游览时长和早于9点的首站时间，不沿用自动模式每日数量限制', () => {
  const t = trip();
  t.planningInput.scheduleMode = 'free';
  t.planningInput.endDate = t.planningInput.startDate;
  const catalog = Array.from({ length: 6 }, (_, index) => ({
    ...place('free-' + index),
    coordinates: { ...a.coordinates, longitude: 116.4 + index * 0.001 },
  }));
  t.planningInput.selectedPlaceIds = catalog.map((p) => p.id);
  t.days = [
    {
      date: t.planningInput.startDate,
      items: catalog.map((p, index) => ({
        placeId: p.id,
        position: index,
        startTime: index ? '07:00' : '06:00',
        durationMinutes: 20,
      })),
    },
  ];
  const before = structuredClone(t);
  const result = planAmapDays(t, catalog, dayWindows(t, [], [hotel]), [hotel], route);
  assert.deepEqual(result.unassignedPlaceIds, []);
  assert.deepEqual(result.conflicts, []);
  assert.equal(result.days[0].items.length, 6);
  assert.equal(result.days[0].items[0].startTime, '06:00');
  assert.ok(result.days[0].items.every((item) => item.durationMinutes === 20));
  assert.deepEqual(t, before);
});
test('比较酒店闭环的有向耗时，最先最近的景点不一定先游览', () => {
  const t = trip(),
    window = dayWindows(t, [], [hotel])[0];
  const costs = {
    'hotel:a': 10,
    'a:b': 80,
    'b:hotel': 70,
    'hotel:b': 20,
    'b:a': 10,
    'a:hotel': 10,
  };
  const lookup = (from, to) => ({
    source: 'provider',
    durationMinutes:
      costs[from.id.replace('hotel:hotel', 'hotel') + ':' + to.id.replace('hotel:hotel', 'hotel')],
    warnings: [],
  });
  const result = bestAmapDay(t, window, [a, b], hotel, lookup);
  assert.deepEqual(
    result.items.map((i) => i.placeId),
    ['b', 'a'],
  );
  assert.equal(result.travelMinutes, 40);
  assert.equal(result.items[0].startTime, '09:20');
});
test('原顺序排不下时尝试反向顺序，返店与交通仍计入预算', () => {
  const t = trip(),
    window = dayWindows(t, [], [hotel])[0];
  window.end = 12 * 60;
  const lookup = (from, to) => ({
    source: 'provider',
    durationMinutes:
      (from.id.startsWith('hotel:') && to.id === 'a') ||
      (from.id === 'b' && to.id.startsWith('hotel:'))
        ? 100
        : 10,
    warnings: [],
  });
  assert.equal(fitAmapDay(t, window, [a, b], hotel, lookup), null);
  assert.deepEqual(
    bestAmapDay(t, window, [a, b], hotel, lookup).items.map((i) => i.placeId),
    ['b', 'a'],
  );
});
test('可选顺序查询失败时保留已经可行的顺序，不伪造缺失路段', () => {
  const t = trip(),
    window = dayWindows(t, [], [hotel])[0];
  const result = bestAmapDay(t, window, [a, b], hotel, (from, to) => {
    if (from.id.startsWith('hotel:') && to.id === 'b')
      throw new ApiError('ROUTE_UNAVAILABLE', 'Offline', 503);
    return route(from, to);
  });
  assert.deepEqual(
    result.items.map((i) => i.placeId),
    ['a', 'b'],
  );
});
test('快速缓存尝试缺少路段时回退核实，不把未查询误判为排不下', () => {
  const t = trip(),
    lookup = (from, to) => route(from, to);
  lookup.cached = () => {
    throw new ApiError('OPTIONAL_ROUTE_UNCACHED', 'Not cached', 503);
  };
  const result = planAmapDays(t, [a, b], dayWindows(t, [], [hotel]), [hotel], lookup);
  assert.equal(result.unassignedPlaceIds.length, 0);
  assert.equal(result.days.flatMap((d) => d.items).length, 2);
});
test('实际交通取代距离估算，酒店首段与站间耗时用于具体时刻', () => {
  const t = trip(),
    window = dayWindows(t, [], [hotel])[0];
  const items = fitAmapDay(t, window, [a, b], hotel, route);
  assert.equal(items[0].startTime, '09:20');
  assert.equal(items[1].startTime, '10:45');
  assert.equal(items[1].travelMinutesFromPrevious, 10);
  assert.equal(items[1].travelTimeSource, 'provider');
});
test('返店耗时必须计入预算；景点游览能结束但回不来时拒绝该日安排', () => {
  const t = trip(),
    window = dayWindows(t, [], [hotel])[0];
  window.end = 11 * 60;
  assert.ok(fitAmapDay(t, window, [a], null, route));
  assert.equal(
    fitAmapDay(t, window, [a], hotel, (from) => ({
      durationMinutes: from.id.startsWith('hotel:') ? 20 : 70,
      source: 'provider',
      warnings: [],
    })),
    null,
  );
});
test('换酒店当天，出发酒店与当晚返回酒店分别匹配，不返回已退房酒店', () => {
  const t = trip(),
    first = { ...hotel, checkOutDate: '2026-12-12' };
  const second = { ...hotel, id: 'second', checkInDate: '2026-12-12', checkOutDate: '2026-12-13' };
  const windows = dayWindows(t, [], [first, second]);
  assert.equal(windows[1].origin.id, 'hotel');
  assert.equal(hotelForNight([first, second], '2026-12-12').id, 'second');
  assert.equal(hotelForNight([first, second], '2026-12-13'), null);
});
test('固定活动前后真实交通均参加排程，活动时刻不被移动', () => {
  const t = trip();
  t.activities = [
    {
      ...place('lunch'),
      title: '午餐',
      date: '2026-12-11',
      startTime: '12:00',
      durationMinutes: 60,
    },
  ];
  const before = structuredClone(t.activities);
  const plan = planAmapDays(t, [a, b], dayWindows(t, [], [hotel]), [hotel], route);
  assert.equal(plan.unassignedPlaceIds.length, 0);
  assert.equal(plan.conflicts.length, 0);
  assert.deepEqual(t.activities, before);
});

test('正常时段排不下时，仅提前酒店接驳，保留九点游览和返程时间', () => {
  const t = trip(),
    day = dayWindows(t, [], [hotel])[0];
  day.end = 640;
  assert.equal(fitAmapDay(t, day, [a], hotel, route)[0].startTime, '09:00');
  day.arrivalFloor = 530;
  assert.equal(fitAmapDay(t, day, [a], hotel, route), null);
});
