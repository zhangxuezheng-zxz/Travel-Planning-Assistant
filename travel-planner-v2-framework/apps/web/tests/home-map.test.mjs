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
const {
  buildMapMarkers,
  clusterSizeForCount,
  distanceMeters,
  markerSizeForZoom,
  shouldSearchAfterPan,
} = mod.exports;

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

test('缩放只调整图标尺寸，聚合由屏幕距离决定', () => {
  assert.equal(markerSizeForZoom(16), 32);
  assert.equal(markerSizeForZoom(15), 32);
  assert.equal(markerSizeForZoom(14), 26);
  assert.equal(markerSizeForZoom(13), 26);
  assert.equal(markerSizeForZoom(12), 22);

  assert.equal(clusterSizeForCount(2), 34);
  assert.equal(clusterSizeForCount(4), 34);
  assert.equal(clusterSizeForCount(5), 40);
  assert.equal(clusterSizeForCount(9), 40);
  assert.equal(clusterSizeForCount(10), 46);
});

test('不同类别在屏幕重合时合并成一个多色簇', () => {
  const views = buildMapMarkers(
    [place('a', '景点', 10, 10), place('b', '美食', 20, 10), place('c', '住宿', 300, 300)],
    options,
  );
  const cluster = views.find((view) => view.type === 'cluster');
  assert.deepEqual(cluster.counts, { 景点: 1, 美食: 1, 住宿: 0, 车站: 0 });
  assert.equal(cluster.count, 2);
  assert.equal(cluster.size, 34);
  assert.deepEqual(cluster.memberIds, ['a', 'b']);
  assert.equal(views.filter((view) => view.type === 'poi').length, 1);
});

test('选中点不参与聚合，单独显示并置顶', () => {
  const views = buildMapMarkers(
    [place('a', '景点', 10, 10), place('b', '美食', 20, 10), place('c', '住宿', 30, 10)],
    { ...options, selectedId: 'a' },
  );
  const selected = views.find((view) => view.type === 'poi' && view.selected);
  assert.equal(selected.id, 'a');
  const clusters = views.filter((view) => view.type === 'cluster');
  assert.equal(clusters.length, 1);
  assert.deepEqual(clusters[0].memberIds, ['b', 'c']);
  assert.equal(clusters[0].counts.景点, 0);
  assert.equal(clusters[0].counts.美食, 1);
  assert.equal(clusters[0].counts.住宿, 1);
});

test('视口裁剪只留下视口与缓冲区内的点，选中点例外', () => {
  const views = buildMapMarkers(
    [
      place('inside', '景点', 100, 100),
      place('buffer', '美食', 460, 100),
      place('outside', '住宿', 600, 100),
      place('selected', '景点', 900, 900),
    ],
    { ...options, width: 400, height: 400, selectedId: 'selected' },
  );
  const ids = views.flatMap((view) => (view.type === 'poi' ? [view.id] : view.memberIds));
  assert.deepEqual(ids.sort(), ['buffer', 'inside', 'selected']);
});

test('缩小到一定程度后同样的屏幕间距会聚成簇', () => {
  const points = [place('a', '景点', 0, 0), place('b', '美食', 25, 0)];
  const at15 = buildMapMarkers(points, { ...options, zoom: 15 });
  const at12 = buildMapMarkers(points, { ...options, zoom: 12 });
  assert.equal(at15.filter((view) => view.type === 'cluster').length, 1);
  assert.equal(at12.filter((view) => view.type === 'cluster').length, 0);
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
