import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
const source = await readFile(
  new URL('../src/features/trip-create/trip-footprints.ts', import.meta.url),
  'utf8',
);
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const { OPEN_FOOTPRINTS_EVENT, footprintProgress, footprintActionLabel, syncSummary } =
  await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);

const overview = {
  tripId: 'trip',
  total: 5,
  linked: 2,
  existing: 1,
  create: 1,
  future: 1,
  missing: 0,
  stops: [],
};

test('进度与按钮文案随关联数量变化', () => {
  assert.equal(OPEN_FOOTPRINTS_EVENT, 'travel:open-footprints');
  assert.equal(footprintProgress(null), '');
  assert.equal(footprintProgress({ ...overview, total: 0 }), '');
  assert.equal(footprintProgress(overview), '已关联 2/5');
  assert.equal(footprintActionLabel(null), '关联到足迹');
  assert.equal(footprintActionLabel(overview), '关联到足迹');
  assert.equal(footprintActionLabel({ ...overview, linked: 5 }), '已关联全部足迹');
});

test('同步结果按固定顺序给出可读句子', () => {
  assert.deepEqual(
    syncSummary({
      ...overview,
      created: 2,
      linkedExisting: 1,
      alreadyLinked: 2,
      future: 1,
      missing: 1,
    }),
    [
      '已生成 2 条足迹',
      '关联了已有足迹 1 条，未重复创建',
      '此前已关联 2 条',
      '还有 1 站未到日期，结束后可再次同步',
      '有 1 站景点资料缺失，已跳过',
    ],
  );
  assert.deepEqual(
    syncSummary({
      ...overview,
      created: 0,
      linkedExisting: 0,
      alreadyLinked: 0,
      future: 0,
      missing: 0,
    }),
    ['这个行程的足迹已经关联过了'],
  );
  assert.deepEqual(
    syncSummary({
      ...overview,
      created: 0,
      linkedExisting: 0,
      alreadyLinked: 3,
      future: 2,
      missing: 0,
    }),
    ['此前已关联 3 条', '还有 2 站未到日期，结束后可再次同步'],
  );
});
