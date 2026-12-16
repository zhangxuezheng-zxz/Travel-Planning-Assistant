import type { Destination } from '@travel/shared';

export interface CityGroup {
  province: Destination;
  cities: Destination[];
}

const byAdcode = (a: Destination, b: Destination) =>
  a.adcode.localeCompare(b.adcode) || a.name.localeCompare(b.name);

export function sortDestinations(items: Destination[]) {
  return [...items].sort(byAdcode);
}

/** 把城市按省级行政区归组；没有城市建设数据的省份不展示。 */
export function groupCitiesByProvince(
  provinces: Destination[],
  cities: Destination[],
): CityGroup[] {
  const groups = new Map<string, CityGroup>();
  for (const province of sortDestinations(provinces)) {
    if (province.level === 'province') groups.set(province.id, { province, cities: [] });
  }
  for (const city of sortDestinations(cities)) {
    const group = city.parentId ? groups.get(city.parentId) : undefined;
    if (group) group.cities.push(city);
  }
  return [...groups.values()].filter((group) => group.cities.length > 0);
}

/** 支持按城市名、行政区编码或省份名搜索；结果最多返回 30 个城市。 */
export function searchCities(
  cities: Destination[],
  provinces: Destination[],
  query: string,
): Destination[] {
  const keyword = query.trim();
  if (!keyword) return [];
  const provinceIds = new Set(
    provinces.filter((province) => province.name.includes(keyword)).map((province) => province.id),
  );
  return sortDestinations(cities)
    .filter(
      (city) =>
        city.name.includes(keyword) ||
        city.adcode.startsWith(keyword) ||
        (city.parentId !== null && provinceIds.has(city.parentId)),
    )
    .slice(0, 30);
}
