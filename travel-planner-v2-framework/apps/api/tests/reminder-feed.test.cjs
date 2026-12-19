require('reflect-metadata');
const test = require('node:test');
const assert = require('node:assert/strict');
const { collectReminders } = require('../dist/users/reminder.service');

test('购票、值机与车票到时生效，完成、过期或暂停后不再推送', () => {
  const now = Date.parse('2027-01-01T08:00:00+08:00');
  const trip = {
    id: 'trip',
    destination: '北京',
    startDate: '2027-01-15',
    endDate: '2027-01-18',
    transport_mode: 'transit',
    state: {},
    tickets: [
      {
        id: 'ticket',
        number: 'G1',
        type: 'train',
        departureAt: '2027-01-01T08:30:00+08:00',
        reminderLeadMinutes: 30,
        reminderEnabled: true,
        departureStation: '北京',
        arrivalStation: '上海',
      },
    ],
  };
  const due = (time = now) => collectReminders([trip], time, true).due;
  assert.deepEqual(due(now - 1), []);
  assert.deepEqual(
    due()
      .map((r) => r.kind)
      .sort(),
    ['ticket-out', 'transport-departure'],
  );
  assert.deepEqual(due(now + 3600000), []);
  assert.deepEqual(collectReminders([trip], now, false).due, []);
  trip.state.reminders = { enabled: true, train: true, completed: due().map((r) => r.id) };
  trip.tickets[0].reminderCompleted = true;
  assert.deepEqual(due(), []);
  trip.startDate = '2027-01-01';
  trip.state.reminders = {
    enabled: true,
    flight: true,
    departureTime: '10:00',
    checkInLeadMinutes: 120,
  };
  assert.deepEqual(
    due().map((r) => r.kind),
    ['flight-checkin'],
  );
});
test('旧打包时间不再触发通知，待打包红点保留至装好', () => {
  const now = Date.parse('2027-01-01T09:00:00Z');
  const state = {
    packing: [{ id: 'a', label: '伞', packed: false }],
    packingReminder: { enabled: true, remindAt: new Date(now).toISOString() },
  };
  const rows = [
    {
      id: 't',
      destination: '北京',
      startDate: '2027-01-04',
      endDate: '2027-01-05',
      transport_mode: 'walking',
      state,
    },
  ];
  assert.deepEqual(collectReminders(rows, now, true), { packing: { t: 1 }, due: [] });
  assert.deepEqual(collectReminders(rows, now + 86400000, true), { packing: { t: 1 }, due: [] });
  state.packing[0].packed = true;
  assert.deepEqual(collectReminders(rows, now, true), { packing: {}, due: [] });
});
