import test from 'node:test';
import { setImmediate } from 'node:timers';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { createRequire } from 'node:module';
const compile = (file) =>
  ts.transpileModule(
    readFileSync(new URL('../src/features/trip-create/' + file, import.meta.url), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText;
const modules = {};
modules['@travel/shared/trip-logistics'] = createRequire(import.meta.url)(
  '@travel/shared/trip-logistics',
);
test('打包只提示红点，交通提醒到时只通知一次', async () => {
  let effect, tick, refresh;
  const notifications = [];
  const badges = [];
  const store = new Map();
  let cleanup;
  const real = {
    document: globalThis.document,
    window: globalThis.window,
    localStorage: globalThis.localStorage,
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
  };
  try {
    globalThis.document = { hidden: false, addEventListener() {}, removeEventListener() {} };
    globalThis.window = {
      addEventListener(name, fn) {
        if (name === 'travel-reminders-changed') refresh = fn;
      },
      removeEventListener() {},
    };
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key) => store.get(key) ?? null,
        setItem: (key, value) => store.set(key, value),
      },
    });
    globalThis.setInterval = (fn) => {
      tick = fn;
      return 1;
    };
    globalThis.clearInterval = () => {};
    const mod = { exports: {} };
    new Function('require', 'module', 'exports', compile('use-timed-reminders.ts'))(
      (name) =>
        name === 'react'
          ? {
              useEffect: (fn) => {
                effect = fn;
              },
            }
          : modules[name],
      mod,
      mod.exports,
    );
    let timed = true;
    const state = {
      packing: [{ id: '1', label: '充电器', packed: false }],
      reminders: null,
    };
    let transportTickets = [];
    const client = {
      request: async (url) => {
        assert.equal(url, '/users/me/reminders');
        return {
          settings: { configured: true, timed },
          packing: state.packing[0].packed ? {} : { trip: 1 },
          due: [
            ...modules['@travel/shared/trip-logistics'].ticketReminders('trip', transportTickets),
          ].filter(Boolean),
        };
      },
    };
    mod.exports.useTimedReminders(
      client,
      'owner',
      (message) => notifications.push(message),
      (feed) => badges.push(!!feed.packing.trip),
    );
    cleanup = effect();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(notifications.length, 0);
    assert.equal(badges.at(-1), true);
    await tick();
    assert.equal(notifications.length, 0);
    assert.equal(badges.at(-1), true);
    state.packing[0].packed = true;
    refresh();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(notifications.length, 0);
    assert.equal(badges.at(-1), false);
    state.packing[0].packed = false;
    refresh();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(badges.at(-1), true);
    assert.equal(notifications.length, 0);
    cleanup();
    cleanup = effect();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(badges.at(-1), true);
    assert.equal(notifications.length, 0);
    // 新增交通票后立即刷新提醒；完成提醒后再次刷新，不留下旧队列。
    transportTickets = [
      {
        id: 'transport',
        type: 'train',
        number: 'G100',
        departureStation: '北京南',
        arrivalStation: '上海虹桥',
        departureAt: new Date(Date.now() + 59000).toISOString(),
        reminderLeadMinutes: 1,
        reminderEnabled: true,
        reminderCompleted: false,
        completed: false,
      },
    ];
    timed = false;
    await tick();
    assert.equal(notifications.length, 0);
    timed = true;
    refresh();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(notifications.length, 1);
    assert.match(notifications[0], /G100/);
    transportTickets[0].reminderCompleted = true;
    refresh();
    await new Promise((resolve) => setImmediate(resolve));
    await tick();
    assert.equal(notifications.length, 1);
  } finally {
    if (cleanup) cleanup();
    for (const [key, value] of Object.entries(real)) {
      if (key === 'localStorage')
        Object.defineProperty(globalThis, key, { configurable: true, value });
      else if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  }
});
