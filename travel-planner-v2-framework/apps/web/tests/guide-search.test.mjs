import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(
  new URL('../src/features/trip-create/guide-search.ts', import.meta.url),
  'utf8',
);
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});

function setup(blocked = false) {
  const listeners = new Map();
  const events = [];
  const document = {
    hidden: false,
    addEventListener: (name, listener) => listeners.set(name, listener),
    removeEventListener: (name, listener) => {
      if (listeners.get(name) === listener) listeners.delete(name);
    },
  };
  const window = {
    ...document,
    location: {
      assign(url) {
        events.push(url);
        if (blocked) throw Error('Blocked');
      },
    },
    setTimeout: (fn) => listeners.set('timer', fn),
    clearTimeout: () => listeners.delete('timer'),
  };
  const api = {};
  new Function('exports', 'window', 'document', outputText)(api, window, document);
  return {
    ...api,
    events,
    document,
    listeners,
    start: () =>
      api.launchGuideApp(
        '故宫',
        () => events.push('help'),
        () => events.push('left'),
      ),
  };
}

test('微信优先于手机标识，iPad 桌面模式仍走 App，桌面浏览器使用网页', () => {
  const { guideChannel } = setup();
  assert.equal(guideChannel('iPhone Mobile MicroMessenger/8.0'), 'wechat');
  assert.equal(guideChannel('Android Mobile micromessenger'), 'wechat');
  assert.equal(guideChannel('iPhone Safari'), 'mobile');
  assert.equal(guideChannel('Macintosh Safari', 5), 'mobile');
  assert.equal(guideChannel('Android Chrome'), 'mobile');
  assert.equal(guideChannel('Windows Chrome'), 'desktop');
});

test('系统浏览器仅接收片段里的关键词，特殊字符不会被解析成额外参数', () => {
  const { guideHandoffUrl, readGuideKeyword, guideAppUrl, guideUrl } = setup();
  const phrase = '故宫 & A+B #夜景? 100%';
  const handoff = new URL(
    guideHandoffUrl(phrase),
    'https://example.com/trips/private?token=private',
  );
  assert.equal(handoff.pathname, '/guide/xiaohongshu');
  assert.equal(handoff.search, '');
  assert.equal(readGuideKeyword(handoff.hash), phrase);
  assert.equal(readGuideKeyword('#keyword=' + 'A'.repeat(61)), '');
  assert.equal(readGuideKeyword('#other=abc'), '');
  for (const url of [guideAppUrl(phrase), guideUrl(phrase)]) {
    assert.deepEqual([...new URL(url).searchParams], [['keyword', phrase]]);
  }
  assert.equal(new URL(guideUrl(phrase)).origin, 'https://www.xiaohongshu.com');
});

test('点击时立即尝试打开小红书，明确阻止或超时仍在前台时只提示一次', () => {
  for (const blocked of [true, false]) {
    const { start, events, listeners } = setup(blocked);
    start();
    assert.equal(events[0], 'xhsdiscover://search/result?keyword=' + encodeURIComponent('故宫'));
    if (!blocked) {
      assert.equal(events.length, 1);
      listeners.get('timer')();
    }
    assert.deepEqual(events.slice(1), ['help']);
    assert.equal(listeners.size, 0);
  }
});

test('切到 App 后、手动关闭面板或改词后不会再弹出旧提示', () => {
  for (const action of ['visibilitychange', 'pagehide', 'cancel']) {
    const { start, document, events, listeners } = setup();
    const cancel = start();
    const delayed = listeners.get('timer');
    if (action === 'cancel') cancel();
    else {
      document.hidden = true;
      listeners.get(action)();
    }
    document.hidden = false;
    delayed();
    assert.deepEqual(events.slice(1), action === 'cancel' ? [] : ['left']);
    assert.equal(listeners.size, 0);
  }
});
