import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
const source = await readFile(
  new URL('../src/features/trip-create/repair-day.ts', import.meta.url),
  'utf8',
);
const mod = {};
new Function(
  'exports',
  ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText,
)(mod);
const date = '2026-12-18';
const item = (placeId, startTime) => ({
  placeId,
  startTime,
  durationMinutes: 60,
  travelMinutesFromPrevious: 0,
});
const context = {
  date,
  start: 540,
  end: 1080,
  blocked: [],
  conflicts: [],
  travelComplete: true,
  legs: [],
};
const repair = (items, change, activities = [], open = () => true) =>
  mod.repairDay({ date, items }, activities, { ...context, ...change }, 15, open);
test('只调整必要时刻，保留景点顺序和时长并预留交通、休息', () => {
  const items = [item('a', '09:00'), item('b', '10:30'), item('c', '15:00')];
  const fixed = repair(items, { legs: [{ durationMinutes: 40 }, { durationMinutes: 10 }] });
  assert.deepEqual(fixed.items, [items[0], item('b', '10:55'), items[2]]);
  assert.equal(items[1].startTime, '10:30');
});
test('从酒店返程倒推，固定活动不动，不能为满足返程而早于开放时间', () => {
  const items = [item('a', '17:00')];
  const home = { returnTransferMinutes: 40, legs: [{ kind: 'return', durationMinutes: 40 }] };
  assert.equal(repair(items, home).items[0].startTime, '16:20');
  assert.equal(
    repair(items, home, [], (_, time) => time >= '16:30'),
    null,
  );
  const activity = { date, startTime: '17:40', durationMinutes: 15 };
  assert.equal(
    repair(items, { legs: [{ durationMinutes: 15 }] }, [activity]).items[0].startTime,
    '16:25',
  );
});
test('跳过车票占用时间，不在缺失路线或时间不足时生成方案', () => {
  const items = [item('a', '09:00')];
  assert.equal(repair(items, { blocked: [{ start: 540, end: 600 }] }).items[0].startTime, '10:00');
  assert.equal(repair(items, { travelComplete: false }), null);
  assert.equal(repair(items, { end: 560 }), null);
  assert.equal(repair(items, {}), null);
});
