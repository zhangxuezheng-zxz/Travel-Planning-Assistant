const test = require('node:test');
const assert = require('node:assert/strict');
const catalog = require('../../../packages/shared/data/beijing.json');
const current = catalog;
const baselineCatalog = researchBaseline();
function researchBaseline() {
  const snapshot = require('../migrations/data/beijing-20261121.json');
  const research = require('../scripts/data/beijing-research-20261121.json');
  return {
    places: snapshot.places.map((p) => ({
      ...p,
      datasetId: research.idMap.find((r) => r.id === p.id).datasetId,
    })),
  };
}
const coordinates = require('../scripts/data/beijing-places.json');
const research = require('../scripts/data/beijing-research-20261121.json');
const migration = require('../migrations/data/beijing-20261121.json');
const oldCatalog = require('../migrations/data/beijing-20261102.json');

test('北京历史快照保留426条记录，其中399条具有可用坐标', () => {
  assert.equal(research.attractions.length, 426);
  assert.equal(baselineCatalog.places.length, 399);
  assert.equal(
    research.attractions.filter((p) => ['missing', 'quarantined'].includes(p.coordinate_quality))
      .length,
    27,
  );
  assert.equal(new Set(research.attractions.map((p) => p.attraction_id)).size, 426);
  const included = new Set(baselineCatalog.places.map((p) => p.datasetId));
  for (const p of research.attractions) {
    assert.equal(
      included.has(p.attraction_id),
      !['missing', 'quarantined'].includes(p.coordinate_quality),
    );
  }
  const mapping = new Map(research.idMap.map((p) => [p.datasetId, p]));
  assert.equal(new Set(research.idMap.map((p) => p.id)).size, 426);
  for (const p of catalog.places)
    if (mapping.has(p.datasetId)) assert.equal(p.id, mapping.get(p.datasetId).id);
});

test('旧18个景点ID保持不变，历史快照坐标与原始研究记录一致', () => {
  for (const old of oldCatalog.places) {
    const current = catalog.places.find((p) => p.id === old.id);
    assert.ok(current, '旧行程引用的景点必须保留：' + old.name);
    assert.equal(current.name, old.name);
  }
  const points = new Map(migration.places.map((p) => [p.id, { ...p, coordinateSystem: 'GCJ-02' }]));
  const rows = new Map(migration.places.map((p) => [p.id, p]));
  assert.equal(points.size, baselineCatalog.places.length);
  assert.equal(rows.size, baselineCatalog.places.length);
  for (const p of baselineCatalog.places) {
    const source = research.attractions.find((r) => r.attraction_id === p.datasetId);
    const point = points.get(p.id);
    assert.equal(point.coordinateSystem, 'GCJ-02');
    assert.equal(point.longitude, source.longitude_gcj02_approx);
    assert.equal(point.latitude, source.latitude_gcj02_approx);
    assert.ok(point.longitude >= 115.4 && point.longitude <= 117.6);
    assert.ok(point.latitude >= 39.4 && point.latitude <= 41.1);
    assert.equal(rows.get(p.id).name, p.name);
    assert.equal(rows.get(p.id).openingHoursText, source.opening_hours);
    assert.ok(p.suggestedDurationMinutes > 0);
  }
});

test('扩充目录、坐标和冻结迁移按同一ID、名称、GCJ02坐标逐项对应', () => {
  const frozen = require('../migrations/data/catalog-20261201.json');
  assert.equal(current.places.length, 821);
  assert.equal(current.cities.length, 37);
  assert.equal(current.excludedPlaces.length, 5);
  assert.equal(new Set(current.places.map((p) => p.id)).size, 821);
  const points = new Map(coordinates.places.map((p) => [p.id, p]));
  const rows = new Map(frozen.places.map((p) => [p.id, p]));
  assert.equal(points.size, current.places.length);
  assert.equal(rows.size, current.places.length);
  const cityCodes = new Map(
    coordinates.destinations.filter((d) => d.level === 'city').map((d) => [d.id, d.adcode]),
  );
  for (const p of current.places) {
    const point = points.get(p.id),
      row = rows.get(p.id);
    assert.equal(point.name, p.name);
    assert.equal(row.name, p.name);
    assert.equal(point.coordinateSystem, 'GCJ-02');
    assert.equal(point.longitude, row.longitude);
    assert.equal(point.latitude, row.latitude);
    assert.equal(row.cityAdcode, cityCodes.get(p.cityId));
    assert.ok(Number.isFinite(point.longitude) && point.longitude >= 73 && point.longitude <= 135);
    assert.ok(Number.isFinite(point.latitude) && point.latitude >= 18 && point.latitude <= 54);
    assert.ok(p.suggestedDurationMinutes > 0);
    assert.ok(p.visitInfo.overview);
    assert.equal(p.visitInfo.recordCheckedAt, '2026-11-30');
    if (p.visitInfo.booking.policy.includes('待确认'))
      assert.equal(p.visitInfo.booking.reservationRequired, null);
    if (!p.visitInfo.openingHoursText) assert.ok(p.visitInfo.hours.every((row) => !row.access));
    assert.match(p.visitInfo.coordinateNote, /预览/);
    for (const url of [
      p.sourceUrl,
      p.visitInfo.sourceUrl,
      p.visitInfo.booking.url,
      p.provenance.coordinateSourceUrl,
    ])
      if (url) assert.ok(['http:', 'https:'].includes(new URL(url).protocol));
  }
});

test('关键纠错生效，馆区票价不沿用景区票价，未知预约不等于免预约', () => {
  const byName = new Map(current.places.map((p) => [p.name, p]));
  for (const name of ['中国长城博物馆', '居庸关长城博物馆']) {
    assert.equal(byName.get(name).category, '博物馆');
    assert.equal(byName.get(name).excursion, false);
  }
  assert.equal(byName.get('居庸关长城博物馆').visitInfo.priceText, '票价待确认');
  assert.equal(byName.get('北京百年世界老电话博物馆').visitInfo.priceText, '票价待确认');
  assert.ok(byName.get('北京百年世界老电话博物馆').address.includes('通州'));
  const baiyun = pointsFor('白云山');
  assert.ok(baiyun.longitude > 113.29 && baiyun.longitude < 113.31);
  const forest = pointsFor('奥林匹克森林公园');
  assert.ok(forest.latitude > 40.01);
  for (const old of research.idMap) {
    const p = current.places.find((p) => p.datasetId === old.datasetId);
    if (p) assert.equal(p.id, old.id);
  }
});
function pointsFor(name) {
  return coordinates.places.find((p) => p.name === name);
}
