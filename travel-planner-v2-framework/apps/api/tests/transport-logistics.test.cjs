const test = require('node:test');
const assert = require('node:assert/strict');
const {
  spatialGroups,
  distance,
  departureStay,
  dayWindows,
  logisticsDetails,
  planWithLogistics,
  ticketReminders,
} = require('@travel/shared/trip-logistics');
const { transportTicketInput } = require('../dist/trips/transport-ticket-validation');
const { planRule, RouteNeeded, routeKey } = require('../dist/recommendations/rule-planner');
const makePlace = (id, longitude, latitude = 39.9) => ({
  id,
  cityId: '11000000-0000-4000-8000-000000000001',
  name: id,
  categories: [],
  district: '',
  excursion: false,
  suggestedDurationMinutes: 60,
  coordinates: { longitude, latitude, coordinateSystem: 'GCJ-02' },
});
const west = [makePlace('w1', 116.1), makePlace('w2', 116.11), makePlace('w3', 116.12)];
const east = [makePlace('e1', 116.6), makePlace('e2', 116.61), makePlace('e3', 116.62)];
const places = [west[0], east[0], west[1], east[1], west[2], east[2]];
function trip() {
  return {
    id: 'trip',
    ownerId: 'owner',
    status: 'planned',
    planningInput: {
      cityId: west[0].cityId,
      startDate: '2026-12-31',
      endDate: '2027-01-01',
      pace: 'standard',
      transportMode: 'driving',
      themes: [],
      selectedPlaceIds: places.map((p) => p.id),
    },
    days: [
      { date: '2026-12-31', items: [] },
      { date: '2027-01-01', items: [] },
    ],
    activities: [],
  };
}
function ticket(patch = {}) {
  return {
    id: 'ticket',
    revision: 1,
    type: 'train',
    role: 'arrival',
    number: 'G100',
    departureStation: '出发站',
    arrivalStation: '到达站',
    departureAt: '2026-12-30T23:00:00+08:00',
    arrivalAt: '2026-12-31T10:00:00+08:00',
    bufferMinutes: 60,
    reminderEnabled: true,
    reminderLeadMinutes: 60,
    reminderCompleted: false,
    completed: false,
    ...patch,
  };
}
const hotel = {
  id: 'hotel',
  name: '酒店',
  address: '地址',
  checkInDate: '2026-12-31',
  checkOutDate: '2027-01-02',
  location: { poiId: 'poi', name: '酒店', address: '地址', longitude: 116.13, latitude: 39.9 },
};

test('坐标聚类把交替选择的东西两片景点分开，同一行政区或选择顺序不影响分组', () => {
  const groups = spatialGroups(places, 2);
  assert.equal(groups.length, 2);
  assert.deepEqual(
    groups.map((g) => g.map((p) => p.id[0])),
    [
      ['w', 'w', 'w'],
      ['e', 'e', 'e'],
    ],
  );
  for (const group of groups)
    for (const a of group) for (const b of group) assert.ok(distance(a, b) < 2);
});
test('正式推荐使用地理聚类，仍使用经过服务端查询的交通时长', () => {
  const validPlaces = places.map((p, i) => ({
    ...p,
    name: p.id,
    id: '30000000-0000-4000-8000-' + String(i + 1).padStart(12, '0'),
  }));
  const input = { ...trip().planningInput, selectedPlaceIds: validPlaces.map((p) => p.id) },
    routes = new Map();
  let plan;
  for (;;) {
    try {
      plan = planRule(input, validPlaces, routes);
      break;
    } catch (e) {
      if (!(e instanceof RouteNeeded)) throw e;
      routes.set(routeKey(e.from.id, e.to.id), {
        source: 'provider',
        durationMinutes: 10,
        warnings: [],
      });
    }
  }
  assert.equal(plan.unassignedPlaceIds.length, 0);
  assert.deepEqual(
    plan.days.map((d) => d.items.map((i) => validPlaces.find((p) => p.id === i.placeId).name[0])),
    [
      ['w', 'w', 'w'],
      ['e', 'e', 'e'],
    ],
  );
  assert.equal(plan.days[0].items[1].travelTimeSource, 'provider');
});
test('酒店按前一晚匹配，换酒店与退房当天从旧酒店出发；首日使用当天基地', () => {
  const second = { ...hotel, id: 'next', checkInDate: '2027-01-01', checkOutDate: '2027-01-03' };
  const first = { ...hotel, checkOutDate: '2027-01-01' };
  assert.equal(departureStay([first, second], '2026-12-31', '2026-12-31').id, 'hotel');
  assert.equal(departureStay([first, second], '2027-01-01', '2026-12-31').id, 'hotel');
  assert.equal(departureStay([first, second], '2027-01-02', '2026-12-31').id, 'next');
  assert.equal(departureStay([{ ...hotel, checkInDate: null }], '2026-12-31', '2026-12-31'), null);
});
test('跨年夜间车票使用完整日期，抵达和返程分别约束当天时间，无负分钟', () => {
  const back = ticket({
    id: 'back',
    role: 'departure',
    departureAt: '2027-01-01T16:00:00+08:00',
    arrivalAt: '2027-01-02T07:00:00+08:00',
  });
  const windows = dayWindows(trip(), [ticket(), back], [hotel]);
  assert.equal(windows[0].start, 11 * 60);
  assert.equal(windows[1].end, 15 * 60);
  for (const w of windows) assert.ok(w.start >= 0 && w.end >= w.start && w.end <= 1440);
});
test('重排将酒店首段计入首站时间，所有景点恰好一次，并避开途中接驳和固定活动', () => {
  const t = trip();
  const transfer = ticket({
    role: 'transfer',
    departureAt: '2026-12-31T12:00:00+08:00',
    arrivalAt: '2026-12-31T13:00:00+08:00',
    bufferMinutes: 15,
  });
  t.activities = [
    {
      id: 'a',
      title: '午餐',
      date: '2027-01-01',
      startTime: '12:00',
      durationMinutes: 45,
      coordinates: west[0].coordinates,
    },
  ];
  const plan = planWithLogistics(t, places, [transfer], [hotel]);
  assert.equal(plan.unassignedPlaceIds.length, 0);
  assert.equal(
    new Set(plan.days.flatMap((d) => d.items.map((i) => i.placeId))).size,
    places.length,
  );
  const details = logisticsDetails({ ...t, days: plan.days }, places, [transfer], [hotel]);
  assert.deepEqual(
    details.days.flatMap((d) => d.conflicts),
    [],
  );
  assert.ok(details.days[0].firstTransferMinutes > 0);
  assert.ok(plan.days[0].items[0].startTime > '09:00');
  assert.equal(plan.days[0].items[0].travelMinutesFromPrevious, 0); // 酒店段独立，保留景点首站契约
});
test('保存交通票后能识别既有日程冲突，不伪造未定位酒店坐标', () => {
  const t = trip();
  t.days[0].items = [{ placeId: 'w1', startTime: '09:00', durationMinutes: 60 }];
  const details = logisticsDetails(t, places, [ticket()], [{ ...hotel, location: null }]);
  assert.ok(details.days[0].conflicts.some((s) => s.includes('游览时段')));
  assert.equal(details.days[0].firstTransferMinutes, null);
  assert.ok(details.days[0].warnings.some((s) => s.includes('尚未定位')));
});
test('排不下的景点明确返回未安排集合，不丢弃；午夜占用整日返回空安排', () => {
  const t = trip();
  t.planningInput.endDate = t.planningInput.startDate;
  const blocked = ticket({
    role: 'transfer',
    departureAt: '2026-12-30T23:00:00+08:00',
    arrivalAt: '2027-01-01T01:00:00+08:00',
  });
  const plan = planWithLogistics(t, places, [blocked], [hotel]);
  assert.equal(plan.days[0].items.length, 0);
  assert.equal(plan.unassignedPlaceIds.length, places.length);
});
test('酒店首段交通也避开已录入的车次，不只检查景点游览是否重叠', () => {
  const t = trip();
  t.planningInput.endDate = t.planningInput.startDate;
  t.planningInput.selectedPlaceIds = ['e1'];
  const block = ticket({
    role: 'transfer',
    departureAt: '2026-12-31T09:30:00+08:00',
    arrivalAt: '2026-12-31T10:00:00+08:00',
    bufferMinutes: 0,
  });
  const plan = planWithLogistics(t, places, [block], [hotel]);
  assert.equal(plan.unassignedPlaceIds.length, 0);
  const details = logisticsDetails({ ...t, days: plan.days }, places, [block], [hotel]);
  assert.deepEqual(details.days[0].conflicts, []);
  const start = plan.days[0].items[0].startTime.split(':').map(Number);
  assert.ok(start[0] * 60 + start[1] - details.days[0].firstTransferMinutes >= 600);
});
test('车票校验拒绝无效日期、缺时区、负预留、伪造归属；接受跨年过夜车次', () => {
  const { id, revision, ...value } = ticket();
  void id;
  void revision;
  const input = { ...value, expectedRevision: 0 };
  assert.doesNotThrow(() => transportTicketInput(input));
  for (const patch of [
    { arrivalAt: input.departureAt },
    { arrivalAt: '2026-02-30T10:00:00+08:00' },
    { departureAt: '2026-12-30T23:00' },
    { bufferMinutes: -1 },
    { reminderLeadMinutes: 1441 },
    { expectedRevision: '1' },
    { ownerId: 'other' },
  ])
    assert.throws(() => transportTicketInput({ ...input, ...patch }));
});
test('出发提醒使用完整时间，跨日减提前量；完成、关闭、出行或删除后取消', () => {
  const t = ticket({ departureAt: '2027-01-01T00:30:00+08:00' });
  const reminder = ticketReminders('trip', [t])[0];
  assert.equal(reminder.due, '2026-12-31T15:30:00.000Z');
  assert.ok(reminder.detail.includes('出发站'));
  for (const patch of [
    { reminderEnabled: false },
    { reminderCompleted: true },
    { completed: true },
  ])
    assert.equal(ticketReminders('trip', [{ ...t, ...patch }]).length, 0);
  assert.deepEqual(ticketReminders('trip', []), []);
});
