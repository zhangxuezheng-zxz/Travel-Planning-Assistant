import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const read = (file) =>
  readFileSync(new URL('../src/features/trip-create/' + file, import.meta.url), 'utf8');
const catalog = JSON.parse(read('spot-covers.json'));
const compiled = ts.transpileModule(
  read('trip-photos.ts').replaceAll('import.meta.env.BASE_URL', "'/'"),
  {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  },
).outputText;
const mod = {};
new Function('exports', 'require', compiled)(mod, (name) =>
  name.endsWith('.json')
    ? { __esModule: true, default: catalog }
    : { cityPhoto: (code) => ({ src: code, source: code }) },
);
const names = new Map([
  ['a', '故宫博物院'],
  ['b', '天坛公园'],
  ['c', '其他'],
]);
const trip = (id, ...selectedPlaceIds) => ({
  id,
  planningInput: { cityId: 'bj', selectedPlaceIds },
});
const pick = (trips, remote = new Map(), failed = new Set()) =>
  mod.assignCovers(trips, [{ id: 'bj', adcode: '110100' }], names, remote, failed);
test('同城同景点分配不同实拍，顺序改变不换图', () => {
  const trips = [trip('1', 'a'), trip('2', 'a'), trip('3', 'a', 'b')];
  const { covers } = pick(trips);
  assert.equal(new Set([...covers.values()].map((p) => p.src)).size, 3);
  assert.equal(covers.get('3').landmark, '天坛公园');
  assert.deepEqual(pick(trips.reverse()).covers, covers);
});
test('景点变化后旧图失效，加载失败时换图，缺图时回退城市', () => {
  const a = trip('1', 'c'),
    b = trip('1', 'b');
  const remote = new Map([[mod.selectionKey(a), [{ placeId: 'c', url: 'photo' }]]]);
  assert.equal(pick([a]).missing.length, 1);
  assert.equal(pick([a], remote).covers.get('1').src, 'photo');
  assert.equal(pick([a], remote, new Set(['photo'])).covers.get('1').src, '110100');
  assert.equal(pick([b], remote).covers.get('1').landmark, '天坛公园');
});
test('本地景点图均有对应 WebP 文件', () => {
  for (const photo of Object.values(catalog).flat()) {
    const image = readFileSync(new URL('../public/spot-covers/' + photo.file, import.meta.url));
    assert.equal(image.toString('ascii', 8, 12), 'WEBP');
  }
});
