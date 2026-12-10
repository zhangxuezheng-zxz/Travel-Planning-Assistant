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
for (const file of ['trip-reminders.ts', 'packing-reminder.ts']) {
  const mod = { exports: {} };
  new Function('module', 'exports', compile(file))(mod, mod.exports);
  modules['./' + file.slice(0, -3)] = mod.exports;
}
test('已开启的行李提醒独立于交通提醒开关，到时只提示一次，物品装好后刷新取消', async () => {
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
    const today = modules['./trip-reminders'].shanghaiDate();
    const state = {
      packing: [{ id: '1', label: '充电器', packed: false }],
      packingReminder: { enabled: true, remindAt: new Date(Date.now() - 1000).toISOString() },
      reminders: null,
    };
    let transportTickets = [];
    const client = {
      request: async (url) =>
        url.includes('/transport-tickets')
          ? { items: transportTickets }
          : url.includes('/state')
            ? state
            : {
                items: [
                  {
                    id: 'trip',
                    title: '北京',
                    status: 'planned',
                    packingPendingCount: state.packing.filter((item) => !item.packed).length,
                    planningInput: {
                      startDate: today,
                      endDate: today,
                      transportMode: 'walking',
                      themes: [],
                    },
                  },
                ],
                pageSize: 100,
                total: 1,
              },
    };
    mod.exports.useTimedReminders(
      client,
      'owner',
      (message) => notifications.push(message),
      (pending) => badges.push(pending),
    );
    cleanup = effect();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(notifications.length, 1);
    assert.match(notifications[0], /充电器/);
    assert.equal(badges.at(-1), true);
    await tick();
    assert.equal(notifications.length, 1);
    assert.equal(badges.at(-1), true);
    state.packing[0].packed = true;
    refresh();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(notifications.length, 1);
    assert.equal(badges.at(-1), false);
    state.packingReminder.enabled = false;
    state.packing[0].packed = false;
    refresh();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(badges.at(-1), true);
    assert.equal(notifications.length, 1);
    cleanup();
    cleanup = effect();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(badges.at(-1), true);
    assert.equal(notifications.length, 1);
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
    refresh();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(notifications.length, 2);
    assert.match(notifications[1], /G100/);
    transportTickets[0].reminderCompleted = true;
    refresh();
    await new Promise((resolve) => setImmediate(resolve));
    await tick();
    assert.equal(notifications.length, 2);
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
