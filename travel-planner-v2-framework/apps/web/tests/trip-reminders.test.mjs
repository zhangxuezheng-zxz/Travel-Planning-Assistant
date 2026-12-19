import { createRequire } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(
  new URL('../src/features/trip-create/trip-reminders.ts', import.meta.url),
  'utf8',
);
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const mod = { exports: {} };
new Function('require', 'module', 'exports', compiled)(
  createRequire(import.meta.url),
  mod,
  mod.exports,
);
const {
  buildReminders,
  defaultReminderSettings,
  deleteLegacyReminderSettings,
  readLegacyReminderSettings,
  readReminderSettings,
} = mod.exports;

const trip = {
  id: 'trip-1',
  destination: '北京',
  startDate: '2027-06-10',
  endDate: '2027-06-12',
  themes: ['nature'],
  transport: 'transit',
};

test('航班提醒只生成购票和值机，避免与交通票和打包提醒重复', () => {
  const reminders = buildReminders(trip, {
    enabled: true,
    train: false,
    flight: true,
    saleTime: '08:00',
    departureTime: '13:30',
    departureLeadHours: 2,
    flightTicketLeadDays: 30,
    checkInLeadMinutes: 120,
    completed: [],
  });
  const ticket = reminders.find((item) => item.kind === 'flight-ticket-out');
  const checkIn = reminders.find((item) => item.kind === 'flight-checkin');
  assert.deepEqual(
    reminders.map((item) => item.kind),
    ['flight-ticket-out', 'flight-ticket-back', 'flight-checkin'],
  );
  assert.equal(ticket?.due, '2027-05-11T00:00:00.000Z');
  assert.equal(checkIn?.due, '2027-06-10T03:30:00.000Z');
  assert.match(checkIn?.detail ?? '', /航空公司/);
});

test('关闭购票和值机后不生成通用待办，日历只导出所选提醒', () => {
  const settings = defaultReminderSettings('walking');
  assert.deepEqual(buildReminders(trip, settings), []);
  const reminders = buildReminders(trip, { ...settings, train: true });
  assert.deepEqual(
    reminders.map((item) => item.kind),
    ['ticket-out', 'ticket-back'],
  );
  const calendar = mod.exports.calendarFile(reminders);
  assert.doesNotMatch(calendar, /出发前整理|准备出发/);
  assert.equal(calendar.match(/BEGIN:VEVENT/g).length, 2);
});

test('默认提醒按交通方式决定是否默认开启铁路购票', () => {
  assert.equal(defaultReminderSettings('transit').train, true);
  assert.equal(defaultReminderSettings('walking').train, false);
});

test('读取提醒设置时校验非法字段并回退默认值', () => {
  const settings = readReminderSettings(
    { enabled: false, train: true, departureTime: 'garbage', flightTicketLeadDays: 0 },
    'transit',
  );
  assert.equal(settings.enabled, false);
  assert.equal(settings.train, true);
  assert.equal(settings.departureTime, '09:00');
  assert.equal(settings.flightTicketLeadDays, 30);
  assert.deepEqual(readReminderSettings(null, 'transit'), {
    enabled: true,
    train: true,
    flight: false,
    saleTime: '08:00',
    departureTime: '09:00',
    departureLeadHours: 2,
    flightTicketLeadDays: 30,
    checkInLeadMinutes: 120,
    completed: [],
  });
});

test('旧 localStorage 提醒能读取并迁移到真实 trip.id，删除后才移除旧 key', () => {
  const removed = [];
  const store = new Map([
    [
      'wander-reminders:北京:2027-06-10',
      JSON.stringify({ enabled: true, train: true, departureTime: '13:00' }),
    ],
  ]);
  globalThis.localStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, value),
    removeItem: (key) => {
      store.delete(key);
      removed.push(key);
    },
  };
  const legacy = readLegacyReminderSettings('北京', '2027-06-10', 'transit');
  assert.equal(legacy?.train, true);
  assert.equal(legacy?.departureTime, '13:00');
  assert.equal(readLegacyReminderSettings('上海', '2027-06-10', 'transit'), null);
  deleteLegacyReminderSettings('北京', '2027-06-10');
  assert.deepEqual(removed, ['wander-reminders:北京:2027-06-10']);
  assert.equal(readLegacyReminderSettings('北京', '2027-06-10', 'transit'), null);
  delete globalThis.localStorage;
});
