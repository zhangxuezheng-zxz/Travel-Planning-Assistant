import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../src/features/tour/tour.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const api = {};
new Function('exports', outputText)(api);
const { startSession, resumeSession, placeTip } = api;
const user = { id: 'one', onboardingCompleted: false };
const session = { user, accessToken: 'example', expiresAt: '2030-01-01T00:00:00.000Z' };

test('只有注册成功后的自动登录开启引导，普通登录不依赖本机浏览记录', () => {
  assert.equal(startSession(session, 'register').firstLogin, true);
  for (const onboardingCompleted of [true, false, undefined]) {
    const account = { ...user, onboardingCompleted };
    const login = startSession({ ...session, user: account }, 'login');
    assert.equal(login.firstLogin, false);
    assert.equal(resumeSession(login, account).firstLogin, false);
  }
});

test('旧版会话、切换账号和重新登录都不继承首次引导', () => {
  const registration = startSession(session, 'register');
  assert.equal(resumeSession(session, user).firstLogin, false);
  assert.equal(resumeSession(registration, { ...user, id: 'two' }).firstLogin, false);
  assert.equal(startSession(registration, 'login').firstLogin, false);
});

test('注册后偏好设置中途刷新可续填，完成或跳过后刷新不重启引导', () => {
  const registration = startSession(session, 'register');
  const resumed = resumeSession(registration, user);
  assert.equal(resumed.firstLogin, true);
  const ready = { ...user, onboardingCompleted: true };
  assert.equal(resumeSession(resumed, ready).firstLogin, false);
  assert.equal(resumeSession({ ...resumed, user: ready }, ready).firstLogin, false);
});

test('新手提示根据控件位置上下放置，箭头不会越过圆角', () => {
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
  const rail = { x: 317, y: 63, width: 66, height: 355 };
  const card = { width: 285, height: 204 };
  const tip = placeTip({ width: 390, height: 844 }, card, rail, true);
  assert.equal(tip.side, 'left');
  assert.ok(tip.x + card.width < rail.x);
  assert.ok(tip.arrow > 0 && tip.arrow < card.height);
});
