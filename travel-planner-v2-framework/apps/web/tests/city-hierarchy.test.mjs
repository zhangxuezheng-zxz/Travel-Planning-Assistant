import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('../src/lib/city-hierarchy.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const mod = { exports: {} };
new Function('module', 'exports', compiled)(mod, mod.exports);
const { groupCitiesByProvince, searchCities } = mod.exports;

const province = (id, name, adcode) => ({
  id,
  name,
  adcode,
  level: 'province',
  parentId: null,
});
const city = (id, name, adcode, parentId) => ({ id, name, adcode, level: 'city', parentId });

const provinces = [
  province('p-hebei', '河北省', '130000'),
  province('p-zhejiang', '浙江省', '330000'),
  province('p-empty', '空省', '990000'),
];
const cities = [
  city('c-hangzhou', '杭州市', '330100', 'p-zhejiang'),
  city('c-shijiazhuang', '石家庄市', '130100', 'p-hebei'),
  city('c-ningbo', '宁波市', '330200', 'p-zhejiang'),
  city('c-unknown', '未知市', '999900', 'p-missing'),
];

test('城市按省份归组并按行政区编码排序', () => {
  const groups = groupCitiesByProvince(provinces, cities);
  assert.deepEqual(
    groups.map((group) => group.province.name),
    ['河北省', '浙江省'],
  );
  assert.deepEqual(
    groups[1].cities.map((item) => item.name),
    ['杭州市', '宁波市'],
  );
  assert.equal(
    groups.flatMap((group) => group.cities).some((item) => item.name === '未知市'),
    false,
  );
});

test('城市搜索支持城市名、编码和省份名', () => {
  assert.deepEqual(
    searchCities(cities, provinces, '杭州').map((item) => item.name),
    ['杭州市'],
  );
  assert.deepEqual(
    searchCities(cities, provinces, '3301').map((item) => item.name),
    ['杭州市'],
  );
  assert.deepEqual(
    searchCities(cities, provinces, '浙江').map((item) => item.name),
    ['杭州市', '宁波市'],
  );
});

test('空关键词不返回全部城市，空白省份不生成空分组', () => {
  assert.deepEqual(searchCities(cities, provinces, '   '), []);
  assert.equal(
    groupCitiesByProvince(provinces, cities).some((group) => group.province.name === '空省'),
    false,
  );
});
