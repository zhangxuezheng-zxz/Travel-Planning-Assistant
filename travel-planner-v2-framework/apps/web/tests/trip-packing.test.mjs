import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(
  new URL('../src/features/trip-create/trip-packing.ts', import.meta.url),
  'utf8',
);
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const mod = { exports: {} };
new Function('module', 'exports', compiled)(mod, mod.exports);
const { mergePackingCategory, updatePackingItem } = mod.exports;

const common = [{ id: 'standard:id', label: '身份证件', packed: false }];
const context = [{ id: 'context:sun', label: '防晒用品', packed: false }];
const saved = [
  { id: 'standard:id', label: '身份证件', packed: true },
  { id: 'context:sun', label: '防晒用品', packed: true },
  { id: 'personal:hat', label: '帽子', packed: false },
];

test('清单分组只显示本组物品，其他分组和自定义物品不会串组', () => {
  assert.deepEqual(mergePackingCategory(common, saved), [
    { id: 'standard:id', label: '身份证件', packed: true },
  ]);
  assert.deepEqual(mergePackingCategory(context, saved), [
    { id: 'context:sun', label: '防晒用品', packed: true },
  ]);
});

test('勾选类别物品时保留已经保存的其他物品', () => {
  assert.deepEqual(
    updatePackingItem(saved, { id: 'standard:id', label: '身份证件', packed: false }, false),
    [
      { id: 'standard:id', label: '身份证件', packed: false },
      { id: 'context:sun', label: '防晒用品', packed: true },
      { id: 'personal:hat', label: '帽子', packed: false },
    ],
  );
});
