import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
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
const place = (name, suggestedDurationMinutes = 90, categories = ['history']) => ({
  name,
  suggestedDurationMinutes,
  categories,
  source: 'curated',
});
const places = new Map([
  ['a', place('故宫博物院', 240)],
  ['b', place('天坛公园', 180)],
  ['c', place('其他')],
  ['d', place('颐和园', 240)],
  ['e', place('八达岭长城', 180)],
  ['f', place('北海公园', 150)],
  ['g', place('景山公园', 120)],
  ['h', place('天安门广场', 75)],
]);
const trip = (id, ...selectedPlaceIds) => ({
  id,
  planningInput: { cityId: 'bj', selectedPlaceIds, themes: [] },
});
const pick = (trips, remote = new Map(), failed = new Set()) =>
  mod.assignCovers(trips, [{ id: 'bj', adcode: '110100' }], places, remote, failed);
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
test('每个在用景点都能按城市和名称取图，来源、文件、内容一一对应', () => {
  const { cities, places } = JSON.parse(
    readFileSync(new URL('../../../packages/shared/data/beijing.json', import.meta.url), 'utf8'),
  );
  const codes = new Map(cities.map((city) => [city.id, city.adcode]));
  const dir = new URL('../public/spot-covers/', import.meta.url);
  const files = new Set();
  const sources = new Set();
  const hashes = new Set();
  assert.equal(Object.keys(catalog).length, places.length);
  for (const { name, cityId } of places) {
    const code = codes.get(cityId);
    const key = code + ':' + name;
    const photos = catalog[key];
    assert.ok(photos?.length, key);
    assert.equal(mod.dayPhoto(code, [name]), '/spot-covers/' + photos[0].file);
    for (const { file, url, provider = '高德地图' } of photos) {
      const source = new URL(url);
      assert.equal(source.protocol, 'https:', key);
      if (provider === '北京旅游网') assert.match(source.hostname, /^r\d+\.visitbeijing\.com\.cn$/);
      else {
        assert.equal(provider, '高德地图');
        assert.match(
          source.hostname,
          /^(store\.is\.autonavi|aos-comment\.amap|aos-cdn-image\.amap)\.com$/,
        );
      }
      const image = readFileSync(new URL(file, dir));
      assert.equal(image.toString('ascii', 8, 12), 'WEBP', key);
      const hash = createHash('sha256').update(image).digest('hex');
      assert.ok(!files.has(file) && !sources.has(url) && !hashes.has(hash), key);
      files.add(file);
      sources.add(url);
      hashes.add(hash);
    }
  }
  assert.deepEqual(files, new Set(readdirSync(dir).filter((f) => f.endsWith('.webp'))));
});

test('一个、两个和三个景点各有一张照片，按选择顺序展示', () => {
  for (const ids of [['a'], ['g', 'a'], ['g', 'a', 'f']]) {
    const { galleries, missing } = pick([trip('1', ...ids)]);
    assert.deepEqual(
      galleries.get('1').map((p) => p.landmark),
      ids.map((id) => places.get(id).name),
    );
    assert.equal(missing.length, 0);
  }
});
test('超过三个景点时从全部已选地点选出代表景点，首图错开不改变入选范围', () => {
  const row = trip('3', 'f', 'g', 'e', 'd', 'a');
  const { galleries, missing } = pick([trip('1', 'a'), row]);
  assert.deepEqual(
    galleries
      .get('3')
      .map((p) => p.landmark)
      .sort(),
    ['故宫博物院', '颐和园', '八达岭长城'].sort(),
  );
  assert.equal(missing.length, 0);
});
test('已补齐的代表景点优先展示本地图，加载失败后再补查', () => {
  const row = trip('1', 'f', 'g', 'a', 'h');
  const local = pick([row]);
  assert.equal(local.missing.length, 0);
  assert.equal(local.galleries.get('1')[1].credit, '天安门广场 · 北京旅游网');
  const failed = new Set(catalog['110100:天安门广场'].map(({ file }) => '/spot-covers/' + file));
  assert.deepEqual(pick([row], new Map(), failed).missing[0].placeIds, ['h']);
  const remote = new Map([[mod.selectionKey(row), [{ placeId: 'h', url: 'square' }]]]);
  const fallback = pick([row], remote, failed).galleries.get('1');
  assert.equal(fallback[1].credit, '天安门广场 · 高德地图');
  assert.deepEqual(
    fallback.map((p) => p.landmark),
    ['故宫博物院', '天安门广场', '北海公园'],
  );
});
test('无预设代表景点时优先考虑地标、主题与游览时长', () => {
  const row = trip('1', 'f', 'g', 'x', 'y');
  row.planningInput.themes = ['art'];
  const catalog = new Map([
    ...places,
    ['x', place('展馆', 45, ['art'])],
    ['y', place('城市塔', 60, ['landmark'])],
  ]);
  const remote = new Map([
    [
      mod.selectionKey(row),
      [
        { placeId: 'x', url: 'museum' },
        { placeId: 'y', url: 'tower' },
      ],
    ],
  ]);
  const { galleries } = mod.assignCovers(
    [row],
    [{ id: 'bj', adcode: '110100' }],
    catalog,
    remote,
    new Set(),
  );
  assert.deepEqual(
    galleries.get('1').map((p) => p.landmark),
    ['城市塔', '展馆', '北海公园'],
  );
});
test('部分缺图时补查，忽略未选景点和重复来源，失败时只移除对应图片', () => {
  const row = trip('1', 'a', 'b', 'c');
  const local = pick([row]);
  assert.equal(local.missing.length, 1);
  const options = new Map([
    [
      mod.selectionKey(row),
      [
        { url: 'unselected', placeId: 'other' },
        { url: local.covers.get('1').source, placeId: 'c' },
        { url: 'photo', placeId: 'c' },
      ],
    ],
  ]);
  const photos = pick([row], options).galleries.get('1');
  assert.deepEqual(
    photos.map((p) => p.landmark),
    ['故宫博物院', '天坛公园', '其他'],
  );
  assert.equal(photos[2].src, 'photo');
  assert.equal(pick([row], options, new Set(['photo'])).galleries.get('1').length, 2);
  assert.equal(pick([trip('2')]).galleries.get('2')[0].landmark, undefined);
});
