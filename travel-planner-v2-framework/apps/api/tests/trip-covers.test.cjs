require('reflect-metadata');
const test = require('node:test');
const assert = require('node:assert/strict');
const { matchingPhotos, TripCoversService } = require('../dist/trips/trip-covers.service.js');
test('封面只使用近距离同名景点的高德图片', () => {
  const p = { name: '西湖', coordinates: { latitude: 30, longitude: 120 } };
  const url = 'https://store.is.autonavi.com/showpic/test';
  const poi = {
    name: '西湖',
    location: '120,30',
    photos: [{ url }, { url }, { url: 'https://example.org/a' }],
  };
  assert.deepEqual(
    matchingPhotos(p, [
      { ...poi, location: '116,40' },
      { ...poi, name: '西湖饭店' },
    ]),
    [],
  );
  assert.deepEqual(matchingPhotos(p, [poi]), [url]);
});
test('读取封面先验证归属，未授权时不查询地点', async () => {
  const service = new TripCoversService(
    {
      get: async (user, id) => {
        assert.equal(user, 'owner');
        assert.equal(id, 'trip');
        throw Error('denied');
      },
    },
    {},
    {},
  );
  await assert.rejects(service.options('owner', 'trip'), /denied/);
});
