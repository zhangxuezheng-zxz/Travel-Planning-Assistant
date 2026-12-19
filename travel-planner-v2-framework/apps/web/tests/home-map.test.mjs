import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../src/features/home/map-model.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const mod = { exports: {} };
new Function('module', 'exports', compiled)(mod, mod.exports);
const { buildMapMarkers, distanceMeters, markerSizeForZoom, mapScale, shouldSearchAfterPan } =
  mod.exports;

const place = (id, kind, x, y, longitude = 116 + x * 0.0001, latitude = 39 + y * 0.0001) => ({
  id,
  name: id,
  kind,
  longitude,
  latitude,
  x,
  y,
});

const options = { zoom: 15, width: 1000, height: 1000, selectedId: null };

test('仅显示真实地点，缩放逐级补点，坐标和优先顺序保持不变', () => {
  const places = [
    place('a', '景点', 10, 10),
    place('b', '美食', 50, 10),
    place('c', '住宿', 105, 10),
    place('d', '美食', 10, 10),
  ];
  const at = (zoom) => buildMapMarkers(places, { ...options, zoom });
  assert.deepEqual([12, 15, 17].map(markerSizeForZoom), [18, 20, 22]);
  assert.deepEqual(
    at(12).map((p) => p.id),
    ['a', 'c'],
  );
  assert.deepEqual(
    at(17).map((p) => p.id),
    ['a', 'b', 'c'],
  );
  assert.equal(at(12)[0].longitude, places[0].longitude);
  assert.ok(at(17).every((p) => !('count' in p)));
  const projected = (zoom) =>
    buildMapMarkers(
      places.map((p) => ({ ...p, x: p.x * 2 ** (zoom - 15) })),
      { ...options, zoom },
    );
  assert.deepEqual(
    [14, 15, 16].map((z) => projected(z).length),
    [1, 2, 3],
  );
});

test('选中密集地点后优先保留，缓冲区不遮挡屏幕内的地点', () => {
  const points = [
    place('buffer', '美食', -5, 20),
    place('near', '住宿', 10, 20),
    place('selected', '景点', 12, 20),
    place('far', '美食', 1200, 20),
  ];
  assert.deepEqual(
    buildMapMarkers(points, options).map((p) => p.id),
    ['near'],
  );
  const result = buildMapMarkers(points, { ...options, selectedId: 'selected' });
  assert.equal(result.length, 1);
  assert.equal(result[0].id, 'selected');
  assert.ok(result[0].selected);
  assert.ok(buildMapMarkers(points, { ...options, selectedId: 'far' }).some((p) => p.id === 'far'));
});

test('比例尺依据当前分辨率和纬度换算，米和公里自动切换', () => {
  assert.deepEqual(mapScale(12, 39, 20), { width: 50, label: '1 公里' });
  assert.deepEqual(mapScale(16, 39, 1), { width: 50, label: '50 米' });
  assert.equal(mapScale(15, 0).label, '200 米');
  assert.equal(mapScale(15, 65).label, '100 米');
  assert.deepEqual(mapScale(15, 39, 0), mapScale(15, 39));
});

test('拖动距离超过阈值才重新搜索，缩放本身不搜索', () => {
  const center = { longitude: 116.4, latitude: 39.9 };
  const near = { longitude: 116.401, latitude: 39.9 };
  const far = { longitude: 116.404, latitude: 39.9 };
  assert.ok(distanceMeters(center, near) < 200);
  assert.ok(distanceMeters(center, far) > 200);
  assert.equal(shouldSearchAfterPan(center, near), false);
  assert.equal(shouldSearchAfterPan(center, far), true);
});
