import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const read = (file) => readFileSync(new URL(file, import.meta.url));
const json = (file) => JSON.parse(read(file).toString());

test('每个目的地都有独立的本地实拍封面，且来源与行政区对应', () => {
  const cities = json('../../api/migrations/data/china-destinations.json').flatMap((p) => p[2]);
  const credits = json('../src/features/trip-create/city-credits.json');
  const sources = json('../public/city-covers/sources.json');
  const originals = { 110100: 'beijing', 330100: 'hangzhou' };
  const hashes = new Set();
  for (const [code, city] of cities) {
    const original = originals[code];
    const data = read(
      original ? `../src/assets/${original}-cover.jpg` : `../public/city-covers/${code}.webp`,
    );
    if (!original) {
      assert.equal(data.toString('ascii', 8, 12), 'WEBP', city);
      assert.equal(sources[code].city, city);
      assert.equal(credits[code], `${sources[code].name} · ${sources[code].provider}`);
      assert.equal(new URL(sources[code].url).protocol, 'https:');
    }
    const hash = createHash('sha256').update(data).digest('hex');
    assert.ok(!hashes.has(hash), city);
    hashes.add(hash);
  }
});
