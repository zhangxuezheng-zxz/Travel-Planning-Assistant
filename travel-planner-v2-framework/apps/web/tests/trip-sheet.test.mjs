import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(
  new URL('../src/features/trip-create/trip-sheet.ts', import.meta.url),
  'utf8',
);
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const module = { exports: {} };
new Function('module', 'exports', compiled)(module, module.exports);
const { sheetHeightsFor, snapSheet } = module.exports;

test('一次短距离上拉即可完全展开，一次下拉即可收起', () => {
  const heights = sheetHeightsFor(700);
  assert.equal(snapSheet('collapsed', 60, 0.1, heights.collapsed, heights), 'expanded');
  assert.equal(snapSheet('half', 60, 0.1, heights.half, heights), 'expanded');
  assert.equal(snapSheet('expanded', -60, -0.1, heights.expanded, heights), 'collapsed');
  assert.equal(snapSheet('collapsed', 12, 0.5, heights.collapsed, heights), 'expanded');
  assert.equal(snapSheet('half', 4, 0.5, heights.half, heights), 'half');
});
test('吸附高度以地图实际区域计算，在窄屏与横屏保留顶部导航空间', () => {
  for (const viewport of [320, 568, 700, 1000]) {
    const heights = sheetHeightsFor(viewport);
    assert.equal(heights.collapsed, 88);
    assert.ok(heights.half >= 88 && heights.half < heights.expanded);
    assert.equal(viewport - heights.expanded, 112);
    assert.equal(snapSheet('half', 10, 0.01, heights.half, heights), 'half');
  }
});

test('短横屏把标题和日期放在一排，留出行程滚动区域', () => {
  const heights = sheetHeightsFor(312, true);
  assert.equal(heights.expanded, 252);
  assert.equal(snapSheet('half', 40, 0.2, heights.half, heights), 'expanded');
});
