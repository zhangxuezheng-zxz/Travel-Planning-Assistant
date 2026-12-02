import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const code = ts.transpileModule(
  readFileSync(new URL('../src/features/trip-create/packing-reminder.ts', import.meta.url), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText;
const mod = { exports: {} };
new Function('module', 'exports', code)(mod, mod.exports);
const { buildPackingReminder, shanghaiReminderInput } = mod.exports;
test('打包提醒仅包含未装好物品，全部装好、关闭及空清单不提醒', () => {
  const items = [
    { id: '1', label: '身份证件', packed: true },
    { id: '2', label: '充电器', packed: false },
  ];
  const settings = { enabled: true, remindAt: '2026-12-10T12:00:00.000Z' };
  const value = buildPackingReminder('trip', '北京之旅', items, settings);
  assert.match(value.detail, /1 件/);
  assert.match(value.detail, /充电器/);
  assert.ok(!value.detail.includes('身份证件'));
  assert.equal(
    buildPackingReminder(
      'trip',
      '北京',
      items.map((item) => ({ ...item, packed: true })),
      settings,
    ),
    null,
  );
  assert.equal(buildPackingReminder('trip', '北京', [], settings), null);
  assert.equal(buildPackingReminder('trip', '北京', items, { ...settings, enabled: false }), null);
  assert.equal(
    buildPackingReminder('trip', '北京', items, { ...settings, remindAt: 'invalid' }),
    null,
  );
});
test('提醒时间明确采用北京时间，跨年正确', () => {
  assert.equal(shanghaiReminderInput('2026-12-31T18:00:00Z'), '2027-01-01T02:00');
});
