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
test('附近的同名车站和不同分馆不能代替景点照片', () => {
  const match = (name, candidate) =>
    matchingPhotos({ name, coordinates: { longitude: 121, latitude: 31 } }, [
      {
        name: candidate,
        location: '121,31',
        photos: [{ url: 'https://store.is.autonavi.com/showpic/test' }],
      },
    ]);
  assert.deepEqual(match('豫园', '豫园(地铁站)'), []);
  assert.deepEqual(match('天涯海角', '天涯海角（公交站）'), []);
  assert.deepEqual(match('上海博物馆（人民广场馆）', '上海博物馆(东馆)'), []);
  assert.equal(match('上海博物馆（人民广场馆）', '上海博物馆(人民广场馆)').length, 1);
  assert.equal(match('青龙寺', '青龙寺(暂停开放)').length, 1);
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

test('按选择顺序查找三处不同景点，跳过缺图景点并保留备选照片', async () => {
  const ids = ['a', 'b', 'c', 'd', 'e'];
  const service = new TripCoversService(
    { get: async () => ({ planningInput: { cityId: 'bj', selectedPlaceIds: ids } }) },
    {
      getCity: async () => ({ adcode: '110100' }),
      getPlaces: async () => ids.map((id) => ({ id, cityId: 'bj' })),
    },
    { values: { amapWebServiceKey: 'unit-test' } },
  );
  const calls = [];
  service.lookup = async ({ id }) => {
    calls.push(id);
    return id === 'b' ? [] : [id + '-1', id + '-2'];
  };
  const photos = await service.options('owner', 'trip');
  assert.deepEqual(calls, ['a', 'b', 'c', 'd']);
  assert.deepEqual(
    photos.map((p) => p.placeId),
    ['a', 'a', 'c', 'c', 'd', 'd'],
  );
});

test('按补图优先级查询选择列表末尾的景点，排除未选和重复地点', async () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const service = new TripCoversService(
    { get: async () => ({ planningInput: { cityId: 'bj', selectedPlaceIds: ids } }) },
    {
      getCity: async () => ({ adcode: '110100' }),
      getPlaces: async (selected) => selected.map((id) => ({ id, cityId: 'bj' })),
    },
    { values: { amapWebServiceKey: 'unit-test' } },
  );
  service.lookup = async ({ id }) => [id + '-1'];
  const photos = await service.options('owner', 'trip', ['h', 'outside', 'g', 'h']);
  assert.deepEqual(
    photos.map((p) => p.placeId),
    ['h', 'g'],
  );
});
