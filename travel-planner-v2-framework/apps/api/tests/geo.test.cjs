const { afterEach, test } = require('node:test');
const assert = require('node:assert/strict');
const { GeoService } = require('../dist/geo/geo.service');

const originalFetch = global.fetch;
afterEach(() => {
  global.fetch = originalFetch;
});

test('province GeoJSON is fetched once and then served from cache', async () => {
  let calls = 0;
  global.fetch = async () => {
    calls += 1;
    return {
      ok: true,
      status: 200,
      json: async () => ({ features: [{ properties: { adcode: 330100, name: '杭州市' } }] }),
    };
  };

  const service = new GeoService();
  const first = await service.regions('330000');
  const second = await service.regions('330000');

  assert.equal(first.features.length, 1);
  assert.deepEqual(second, first);
  assert.equal(calls, 1);
});

test('upstream failure becomes a clear 502 error', async () => {
  global.fetch = async () => ({ ok: false, status: 503 });

  await assert.rejects(
    () => new GeoService().regions('330000'),
    (error) => error.code === 'GEO_UNAVAILABLE' && error.getStatus() === 502,
  );
});

test('empty or malformed upstream data is rejected', async () => {
  global.fetch = async () => ({ ok: true, status: 200, json: async () => ({ features: [] }) });

  await assert.rejects(
    () => new GeoService().regions('330000'),
    (error) => error.code === 'GEO_UNAVAILABLE',
  );
});
