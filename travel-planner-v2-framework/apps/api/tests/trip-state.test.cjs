const test = require('node:test');
const assert = require('node:assert/strict');
const { merge, normalize } = require('../dist/trips/trip-state.service.js');

const PLACE = '30000000-0000-4000-8000-000000000001';
const KEY = `2026-11-18:${PLACE}`;

test('state defaults to empty shape and drops unknown fields', () => {
  assert.deepEqual(normalize(null), {
    visited: [],
    footprints: {},
    bookings: {},
    stay: { name: '', address: '' },
    stayLocation: null,
    stays: [],
    staysRevision: 0,
    packing: [],
    packingReminder: { enabled: false, remindAt: null },
    reminders: null,
  });
  const state = normalize({
    visited: [KEY, 'not-a-key', 42],
    bookings: { [PLACE]: 'booked', other: 'nonsense' },
    stay: { name: 'A', address: 'B', extra: 'ignored' },
    stayLocation: {
      poiId: 'POI1',
      name: '酒店',
      address: '地址',
      longitude: 116.4,
      latitude: 39.9,
      extra: 'ignored',
    },
    packing: [{ id: 'p1', label: '充电器', packed: true }, { id: 'p2' }],
    reminders: { enabled: true },
    unknown: 'ignored',
  });
  assert.deepEqual(state.visited, [KEY]);
  assert.deepEqual(state.bookings, { [PLACE]: 'booked' });
  assert.deepEqual(state.stay, { name: 'A', address: 'B' });
  assert.deepEqual(state.stayLocation, {
    poiId: 'POI1',
    name: '酒店',
    address: '地址',
    longitude: 116.4,
    latitude: 39.9,
  });
  assert.deepEqual(state.packing, [{ id: 'p1', label: '充电器', packed: true }]);
  assert.deepEqual(state.reminders, {
    enabled: true,
    train: false,
    flight: false,
    saleTime: '08:00',
    departureTime: '09:00',
    departureLeadHours: 2,
    flightTicketLeadDays: 30,
    checkInLeadMinutes: 120,
    completed: [],
  });
});

test('legacy reminders.stayLocation is migrated to stayLocation', () => {
  const state = normalize({
    stay: { name: '旧酒店', address: '旧地址' },
    reminders: {
      stayLocation: {
        poiId: 'POI2',
        name: '旧酒店',
        address: '旧地址',
        longitude: 120.1,
        latitude: 30.2,
      },
    },
  });
  assert.deepEqual(state.stayLocation, {
    poiId: 'POI2',
    name: '旧酒店',
    address: '旧地址',
    longitude: 120.1,
    latitude: 30.2,
  });
  assert.equal(state.reminders, null);
});

test('legacy reminders without reminder fields is dropped', () => {
  const state = normalize({ reminders: { stayLocation: null } });
  assert.equal(state.stayLocation, null);
  assert.equal(state.reminders, null);
});

test('invalid stayLocation coordinates are rejected on save', () => {
  assert.throws(
    () => merge(normalize(null), { stayLocation: { name: 'x', longitude: 181, latitude: 0 } }),
    /经度/,
  );
  assert.throws(
    () => merge(normalize(null), { stayLocation: { name: 'x', longitude: 0, latitude: -91 } }),
    /纬度/,
  );
  assert.throws(
    () => merge(normalize(null), { stayLocation: { name: 'x', longitude: 'nope', latitude: 0 } }),
    /经度/,
  );
});

test('stayLocation poiId is optional and defaults to null', () => {
  const state = normalize({
    stayLocation: { name: '手动', address: '', longitude: 120, latitude: 30 },
  });
  assert.equal(state.stayLocation.poiId, null);
});

test('partial merge keeps sections that were not sent', () => {
  const current = normalize({
    visited: [KEY],
    bookings: { [PLACE]: 'pending' },
    stay: { name: '旧酒店', address: '旧地址' },
    stayLocation: { poiId: 'P', name: '旧酒店', address: '旧地址', longitude: 120, latitude: 30 },
  });
  const next = merge(current, { bookings: { [PLACE]: 'booked' } });
  assert.deepEqual(next.visited, [KEY]);
  assert.deepEqual(next.stay, { name: '旧酒店', address: '旧地址' });
  assert.deepEqual(next.stayLocation, {
    poiId: 'P',
    name: '旧酒店',
    address: '旧地址',
    longitude: 120,
    latitude: 30,
  });
  assert.equal(next.bookings[PLACE], 'booked');
});

test('invalid input is rejected with a specific Chinese message', () => {
  assert.throws(() => merge(normalize(null), { visited: ['nope'] }), /日期:景点ID/);
  assert.throws(() => merge(normalize(null), { bookings: { [PLACE]: 'maybe' } }), /pending/);
  assert.throws(() => merge(normalize(null), { packing: 'nope' }), /packing 必须是数组/);
  assert.throws(() => merge(normalize(null), { stay: { name: 'x'.repeat(121) } }), /最多 120 字/);
  assert.throws(() => merge(normalize(null), { reminders: 'nope' }), /reminders 必须是对象或 null/);
});
