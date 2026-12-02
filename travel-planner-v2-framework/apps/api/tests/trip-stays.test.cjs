const test = require('node:test');
const assert = require('node:assert/strict');
const { stayInput } = require('../dist/trips/trip-stays.controller');
const { readStays } = require('../dist/trips/trip-stays.data');
const input = {
  expectedRevision: 0,
  name: '酒店',
  address: '',
  checkInDate: '2026-12-01',
  checkOutDate: '2026-12-31',
  poiId: null,
};
test('住宿允许30晚、跨年及闰日，拒绝空日期、倒序、同日和31晚', () => {
  assert.doesNotThrow(() => stayInput(input));
  assert.doesNotThrow(() =>
    stayInput({ ...input, checkInDate: '2026-12-31', checkOutDate: '2027-01-01' }),
  );
  assert.doesNotThrow(() =>
    stayInput({ ...input, checkInDate: '2028-02-29', checkOutDate: '2028-03-01' }),
  );
  for (const patch of [
    { checkInDate: null, checkOutDate: null },
    { checkInDate: '2026-02-29' },
    { checkOutDate: '2026-12-01' },
    { checkOutDate: '2026-11-30' },
    { checkOutDate: '2027-01-01' },
    { expectedRevision: -1 },
    { expectedRevision: '0' },
    { latitude: 39.9 },
    { ownerId: 'other' },
  ]) {
    assert.throws(() => stayInput({ ...input, ...patch }));
  }
});
test('旧住宿文字保留为待补日期记录，不采用旧客户端坐标；明确空列表不会复活旧记录', () => {
  const old = {
    stay: { name: '旧酒店', address: '旧地址' },
    stayLocation: { longitude: 0, latitude: 0 },
  };
  assert.equal(readStays(old).items.length, 1);
  assert.equal(readStays(old).items[0].location, null);
  assert.equal(readStays(old).items[0].checkInDate, null);
  assert.deepEqual(readStays({ ...old, stays: [], staysRevision: 2 }), { items: [], revision: 2 });
});
