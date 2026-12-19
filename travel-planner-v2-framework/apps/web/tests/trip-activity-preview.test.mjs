import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const require = createRequire(import.meta.url);
function load(path) {
  const module = { exports: {} };
  const source = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function('require', 'module', 'exports', source)(
    (name) => (name.startsWith('.') ? load(resolve(dirname(path), name + '.ts')) : require(name)),
    module,
    module.exports,
  );
  return module.exports;
}
const { changeDayStart, changeStopDuration, dayStartBounds, previewScheduleChanges } = load(
  fileURLToPath(new URL('../src/features/trip-create/trip-schedule-preview.ts', import.meta.url)),
);
const { buildDays } = load(
  fileURLToPath(new URL('../src/features/trip-create/trip-map-routes.ts', import.meta.url)),
);
const places = ['a', 'b', 'c', 'd'].map((id) => ({
  id,
  cityId: 'city',
  name: id,
  suggestedDurationMinutes: 60,
  categories: [],
  district: 'same',
  excursion: false,
}));
function item(placeId, position = 0, startTime = '09:00') {
  return {
    placeId,
    position,
    startTime,
    durationMinutes: 60,
    travelMinutesFromPrevious: position ? 30 : 0,
    travelTimeSource: position ? 'estimate' : 'none',
    reason: '',
  };
}
function fixture() {
  return {
    planningInput: {
      cityId: 'city',
      startDate: '2026-12-01',
      endDate: '2026-12-02',
      pace: 'standard',
      transportMode: 'walking',
      themes: [],
      selectedPlaceIds: ['a', 'b'],
    },
    days: [
      { date: '2026-12-01', items: [item('a')] },
      { date: '2026-12-02', items: [item('b')] },
    ],
    activities: [
      {
        id: 'activity',
        title: '午餐',
        date: '2026-12-01',
        startTime: '10:45',
        durationMinutes: 60,
        notes: '',
        poiId: 'POI',
        placeName: '餐厅',
        address: '',
        coordinates: { longitude: 116, latitude: 40, coordinateSystem: 'GCJ-02' },
        source: 'amap',
      },
    ],
  };
}

test('景点调序与活动重叠时，预览明确返回冲突而不是到保存时才失败', () => {
  const trip = fixture();
  const preview = previewScheduleChanges(
    trip,
    places,
    [
      { date: '2026-12-01', placeIds: ['a', 'b'] },
      { date: '2026-12-02', placeIds: [] },
    ],
    new Set(['2026-12-01', '2026-12-02']),
  );
  assert.deepEqual(preview.unassigned, []);
  assert.deepEqual(preview.activityConflicts, ['activity']);
  assert.deepEqual(trip.days[1].items, [item('b')]);
});
test('未影响的日程保持原样，活动不冲突时允许保存预览', () => {
  const trip = fixture();
  const preview = previewScheduleChanges(
    trip,
    places,
    [
      { date: '2026-12-01', placeIds: ['a'] },
      { date: '2026-12-02', placeIds: ['b'] },
    ],
    new Set(['2026-12-01']),
  );
  assert.deepEqual(preview.activityConflicts, []);
  assert.deepEqual(preview.days[1], trip.days[1]);
});
test('部分景点超出每日上限时，地图保留未排下站点的 ID 和时间，避免活动路线读取空值', () => {
  const trip = fixture();
  trip.planningInput.selectedPlaceIds = ['a', 'b', 'c', 'd'];
  trip.days[0].items = [item('a'), item('b', 1, '10:45')];
  trip.days[1].items = [item('c'), item('d', 1, '10:45')];
  trip.activities[0].startTime = '17:00';
  const order = [
    { date: '2026-12-01', placeIds: ['a', 'b', 'c', 'd'] },
    { date: '2026-12-02', placeIds: [] },
  ];
  const preview = previewScheduleChanges(
    trip,
    places,
    order,
    new Set(order.map((day) => day.date)),
  );
  assert.equal(preview.unassigned.length, 1);
  const day = buildDays(trip, places, order, preview.days)[0];
  assert.deepEqual(
    new Set(day.stops.map((stop) => stop.placeId)),
    new Set(['a', 'b', 'c', 'd', 'activity']),
  );
  for (const leg of day.legs) {
    assert.equal(typeof leg.from.startTime, 'string');
    assert.equal(typeof leg.to.startTime, 'string');
    assert.ok(leg.from.placeId);
    assert.ok(leg.to.placeId);
  }
  assert.equal(day.stops.find((stop) => stop.placeId === 'c').startTime, '12:30');
});

test('修改一天出发时间整体平移景点时段，保留路段、游览时长和其他日期', () => {
  const trip = fixture();
  trip.activities = [];
  trip.days[0].items = [item('a'), item('b', 1, '10:45')];
  const snapshot = structuredClone(trip);
  const days = changeDayStart(trip, '2026-12-01', '10:30');
  assert.deepEqual(
    days[0].items.map((entry) => entry.startTime),
    ['10:30', '12:15'],
  );
  assert.equal(days[0].items[1].travelMinutesFromPrevious, 30);
  assert.equal(days[0].items[1].durationMinutes, 60);
  assert.deepEqual(days[1], trip.days[1]);
  assert.deepEqual(trip, snapshot);
  assert.deepEqual(dayStartBounds(trip, '2026-12-01'), { min: '00:00', max: '15:15' });
});
test('出发时间超出接口时间窗或与固定活动冲突时拒绝保存，并允许 9 点前出发', () => {
  const trip = fixture();
  assert.equal(changeDayStart(trip, '2026-12-01', '08:30')[0].items[0].startTime, '08:30');
  assert.throws(() => changeDayStart(trip, '2026-12-01', '23:50'), /可选范围/);
  assert.throws(() => changeDayStart(trip, '2026-12-01', 'garbage'), /可选范围/);
  assert.throws(() => changeDayStart(trip, '2026-12-01', '10:30'), /午餐.*冲突/);
  assert.throws(() => changeDayStart(trip, '2026-12-03', '10:30'), /没有可调整/);
  assert.equal(changeDayStart(trip, '2026-12-01', '12:00')[0].items[0].startTime, '12:00');
});

test('自定义出发时间保存后，调序预览继续使用当天已保存的开始时间', () => {
  const trip = fixture();
  trip.activities = [];
  trip.days[0].items[0].startTime = '10:30';
  const preview = previewScheduleChanges(
    trip,
    places,
    [
      { date: '2026-12-01', placeIds: ['a', 'b'] },
      { date: '2026-12-02', placeIds: [] },
    ],
    new Set(['2026-12-01', '2026-12-02']),
  );
  assert.equal(preview.days[0].items[0].startTime, '10:30');
  assert.equal(preview.days[0].items[1].startTime, '12:15');
  assert.equal(trip.days[0].items[0].startTime, '10:30');
});

test('自由模式可修改单个景点时长并顺延后续景点', () => {
  const trip = fixture();
  trip.planningInput.scheduleMode = 'free';
  trip.activities = [];
  trip.days[0].items = [item('a'), item('b', 1, '10:45')];
  const days = changeStopDuration(trip, '2026-12-01', 'a', 30);
  assert.equal(days[0].items[0].durationMinutes, 30);
  assert.equal(days[0].items[1].startTime, '10:15');
  assert.throws(() => changeStopDuration(trip, '2026-12-01', 'a', 10), /15–720/);
});

test('自由调整使用每站的开始时间与时长，保留原有路程和空档', () => {
  const trip = fixture();
  trip.planningInput.scheduleMode = 'free';
  trip.activities = [];
  trip.days[0].items = [item('a'), { ...item('b', 1, '11:00'), travelTimeSource: 'provider' }];
  trip.days[1].items = [];
  const order = trip.days.map((day) => ({
    date: day.date,
    placeIds: day.items.map((i) => i.placeId),
  }));
  const changed = new Set([order[0].date]);
  const preview = (starts, durations = { a: 45 }) =>
    previewScheduleChanges(trip, places, order, changed, durations, starts);
  const shifted = preview({ a: '08:30' });
  assert.deepEqual(
    shifted.days[0].items.map((i) => i.startTime),
    ['08:30', '10:15'],
  );
  assert.equal(shifted.days[0].items[1].travelTimeSource, 'provider');
  assert.equal(shifted.days[1], trip.days[1]);
  const edited = preview({ a: '08:30', b: '14:00' }, { a: 45, b: 75 });
  assert.equal(edited.timeError, '');
  assert.equal(edited.days[0].items[1].startTime, '14:00');
  assert.equal(edited.days[0].items[1].durationMinutes, 75);
  assert.match(preview({ a: '08:30', b: '09:59' }).timeError, /10:00/);
  assert.match(preview({ a: '' }).timeError, /开始时间/);
  assert.match(preview({ b: '23:30' }).timeError, /超出当天/);
  assert.match(preview({}, { a: 0 }).timeError, /游览时长/);
  assert.equal(trip.days[0].items[1].startTime, '11:00');
});

test('跨天后保留指定时间与时长，识别目标日的固定活动冲突', () => {
  const trip = fixture();
  trip.planningInput.scheduleMode = 'free';
  const order = [
    { date: trip.days[0].date, placeIds: ['a', 'b'] },
    { date: trip.days[1].date, placeIds: [] },
  ];
  const preview = (start) =>
    previewScheduleChanges(
      trip,
      places,
      order,
      new Set(order.map((day) => day.date)),
      { b: 75 },
      { b: start },
    );
  const result = preview('14:00');
  assert.equal(result.timeError, '');
  assert.deepEqual(result.days[1].items, []);
  assert.equal(result.days[0].items[1].startTime, '14:00');
  assert.equal(result.days[0].items[1].durationMinutes, 75);
  assert.deepEqual(result.activityConflicts, []);
  assert.deepEqual(preview('11:00').activityConflicts, ['activity']);
});
