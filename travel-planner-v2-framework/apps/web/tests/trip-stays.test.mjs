import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
const source = await readFile(
  new URL('../src/features/trip-create/trip-stays.ts', import.meta.url),
  'utf8',
);
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const { nextStayDate, stayForNight } = await import(
  `data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`
);
test('住宿按夜晚归属，退房当天可换酒店，不把旧记录猜到某一天', () => {
  const first = { checkInDate: '2026-12-01', checkOutDate: '2026-12-03' };
  const second = { checkInDate: '2026-12-03', checkOutDate: '2026-12-04' };
  assert.equal(stayForNight(first, '2026-12-01'), true);
  assert.equal(stayForNight(first, '2026-12-02'), true);
  assert.equal(stayForNight(first, '2026-12-03'), false);
  assert.equal(stayForNight(second, '2026-12-03'), true);
  assert.equal(stayForNight({ checkInDate: null, checkOutDate: null }, '2026-12-01'), false);
});
test('末日退房日期正确跨月、跨年和闰日，空日期不抛错', () => {
  assert.equal(nextStayDate('2026-12-31'), '2027-01-01');
  assert.equal(nextStayDate('2028-02-28'), '2028-02-29');
  assert.equal(nextStayDate('2028-02-29'), '2028-03-01');
  assert.equal(nextStayDate(''), '');
});
