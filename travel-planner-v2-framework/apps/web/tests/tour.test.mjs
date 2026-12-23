import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../src/features/tour/tour.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
function setup(storage) {
  const api = {};
  new Function('exports', 'localStorage', outputText)(api, storage);
  return api;
}

test('入门和行程引导按用户独立记录，重看其中一段不影响另一段', () => {
  const cache = new Map();
  const storage = {
    getItem: (key) => cache.get(key),
    setItem: (key, value) => cache.set(key, value),
    removeItem: (key) => cache.delete(key),
  };
  const { needsTour, rememberTour } = setup(storage);
  assert.equal(needsTour('one', 'intro'), true);
  rememberTour('one', 'intro');
  assert.equal(setup(storage).needsTour('one', 'intro'), false);
  assert.equal(needsTour('one', 'trip'), true);
  assert.equal(needsTour('two', 'intro'), true);
  rememberTour('one', 'trip');
  rememberTour('one', 'trip', false);
  assert.equal(needsTour('one', 'trip'), true);
  assert.equal(needsTour('one', 'intro'), false);
});

test('存储不可访问时引导仍可进入和退出', () => {
  const { needsTour, rememberTour } = setup(null);
  assert.equal(needsTour('one', 'trip'), true);
  assert.doesNotThrow(() => rememberTour('one', 'trip'));
  assert.doesNotThrow(() => rememberTour('one', 'trip', false));
});

test('新手提示根据控件位置上下放置，箭头不会越过圆角', () => {
  const { placeTip } = setup(null);
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [844, 390],
  ]) {
    const frame = { width, height };
    const card = { width: Math.min(306, width - 28), height: 180 };
    const menu = { x: width - 63, y: 7, width: 54, height: 54 };
    const chat = { x: 4, y: height - 180, width: width - 8, height: 105 };
    for (const anchor of [menu, chat]) {
      const tip = placeTip(frame, card, anchor);
      assert.ok(
        tip.x >= 0 && tip.x + card.width <= width && tip.y >= 0 && tip.y + card.height <= height,
      );
      assert.ok(tip.arrow >= 22 && tip.arrow <= card.width - 22);
      if (anchor === menu) assert.ok(tip.y > anchor.y + anchor.height);
      else assert.ok(tip.y + card.height < anchor.y);
    }
  }
});

test('展开右侧菜单后提示始终让开工具栏', () => {
  const { placeTip } = setup(null);
  const rail = { x: 317, y: 63, width: 66, height: 355 };
  const card = { width: 285, height: 204 };
  const tip = placeTip({ width: 390, height: 844 }, card, rail, true);
  assert.equal(tip.side, 'left');
  assert.ok(tip.x + card.width < rail.x);
  assert.ok(tip.arrow > 0 && tip.arrow < card.height);
});
