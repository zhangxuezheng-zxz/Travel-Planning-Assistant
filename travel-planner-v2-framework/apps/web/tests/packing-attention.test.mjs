import { createRequire } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const source = readFileSync(
  new URL('../src/features/trip-create/packing-reminder.ts', import.meta.url),
  'utf8',
);
const mod = { exports: {} };
new Function(
  'require',
  'module',
  'exports',
  ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText,
)(createRequire(import.meta.url), mod, mod.exports);
const { packingAttention } = mod.exports;
test('行李红点只统计未结束的已规划行程；北京时间跨日后自动排除旧清单', () => {
  const trip = {
    status: 'planned',
    planningInput: { endDate: '2026-12-10' },
    packingPendingCount: 3,
  };
  assert.equal(packingAttention(trip, new Date('2026-12-10T15:59:00Z')), 3);
  assert.equal(packingAttention(trip, new Date('2026-12-10T16:00:00Z')), 0);
  assert.equal(packingAttention({ ...trip, status: 'draft' }, new Date('2026-12-09T00:00:00Z')), 0);
  assert.equal(
    packingAttention({ ...trip, packingPendingCount: 0 }, new Date('2026-12-09T00:00:00Z')),
    0,
  );
  assert.equal(packingAttention({ ...trip, planningInput: { endDate: null } }, new Date()), 0);
});
