import type { Destination, Place, Trip } from '@travel/shared';
import catalog from './spot-covers.json';
import { cityPhoto } from './city-photo';

const spots: Record<string, { file: string; url: string; provider?: string }[]> = catalog;
export type Cover = NonNullable<ReturnType<typeof cityPhoto>> & { landmark?: string };
export type RemotePhoto = { url: string; placeId: string };
export const selectionKey = (trip: Trip) =>
  [
    trip.id,
    trip.planningInput.cityId,
    trip.planningInput.themes.join(','),
    ...trip.planningInput.selectedPlaceIds,
  ].join('|');

// 一些标志性景点在目录中归类为历史或自然。按城市匹配，避免把同名异地的景点排到前面。
const signaturePlaces: Record<string, string[]> = {
  '110100': ['故宫博物院', '八达岭长城', '颐和园', '天坛公园', '天安门广场', '慕田峪长城'],
  '120100': ['天津之眼'],
  '310100': ['外滩', '东方明珠广播电视塔', '豫园', '上海迪士尼乐园'],
  '320100': ['中山陵', '夫子庙'],
  '320500': ['拙政园'],
  '330100': ['西湖', '灵隐寺', '雷峰塔'],
  '350200': ['鼓浪屿'],
  '370100': ['趵突泉'],
  '420100': ['黄鹤楼'],
  '440100': ['广州塔'],
  '500100': ['洪崖洞'],
  '510100': ['成都大熊猫繁育研究基地', '宽窄巷子'],
  '530700': ['丽江古城'],
  '610100': ['西安城墙', '大雁塔'],
};

type CoverPlace = Pick<Place, 'name' | 'categories' | 'suggestedDurationMinutes' | 'source'>;
function rankPlaces(trip: Trip, code: string | undefined, places: ReadonlyMap<string, CoverPlace>) {
  const { selectedPlaceIds, themes } = trip.planningInput;
  const ids = [...new Set(selectedPlaceIds)];
  if (ids.length <= 3) return ids;
  const landmarks = code ? signaturePlaces[code] : undefined;
  // 联网搜索的地点默认都带 landmark，只有目录中的地标分类能作为排序依据。
  const score = (id: string) => {
    const place = places.get(id);
    if (!place) return -1;
    const { name, categories, source, suggestedDurationMinutes } = place;
    const signature = landmarks?.includes(name);
    const landmark = source === 'curated' && categories.includes('landmark');
    const matches = themes.some((theme) => categories.includes(theme));
    return (
      (signature ? 1000 : 0) +
      (landmark ? 500 : 0) +
      (matches ? 250 : 0) +
      Math.min(240, suggestedDurationMinutes)
    );
  };
  // 同分沿用行程原顺序，不因图片下载顺序改变入选景点。
  return ids
    .map((id) => ({ id, score: score(id) }))
    .sort((a, b) => b.score - a.score)
    .map((item) => item.id);
}

export function assignCovers(
  trips: Trip[],
  cities: Destination[],
  places: ReadonlyMap<string, CoverPlace>,
  remote: ReadonlyMap<string, RemotePhoto[]>,
  failed: ReadonlySet<string>,
) {
  const covers = new Map<string, Cover>();
  const galleries = new Map<string, Cover[]>();
  const missing: { trip: Trip; placeIds: string[] }[] = [];
  const used = new Set<string>();
  const rows = trips.map((trip) => {
    const code = cities.find((city) => city.id === trip.planningInput.cityId)?.adcode;
    const ids = rankPlaces(trip, code, places);
    const key = selectionKey(trip);
    const groups = ids.map((id) => {
      const name = places.get(id)?.name;
      const photos: Cover[] = [];
      if (name) {
        for (const { url, file, provider = '高德地图' } of spots[code + ':' + name] ?? []) {
          photos.push({
            src: import.meta.env.BASE_URL + 'spot-covers/' + file,
            source: url,
            credit: name + ' · ' + provider,
            landmark: name,
          });
        }
        for (const { placeId, url } of remote.get(key) ?? []) {
          if (placeId === id)
            photos.push({ src: url, source: url, credit: name + ' · 高德地图', landmark: name });
        }
      }
      return { id, photos: photos.filter((p) => !failed.has(p.src)) };
    });
    // 即使已有三张本地图，也要补查排名更高的缺图景点。
    if (
      code &&
      !remote.has(key) &&
      ids.every((id) => places.has(id)) &&
      groups.slice(0, 3).some((g) => !g.photos.length)
    ) {
      missing.push({
        trip,
        placeIds: groups
          .filter((g) => !g.photos.length)
          .slice(0, 6)
          .map((g) => g.id),
      });
    }
    return { trip, code, groups, size: groups.reduce((sum, g) => sum + g.photos.length, 0) };
  });
  rows.sort((a, b) => a.size - b.size || a.trip.id.localeCompare(b.trip.id));
  for (const { trip, code, groups } of rows) {
    const gallery: Cover[] = [];
    for (const { photos } of groups) {
      const available = photos.filter(
        (photo) => !gallery.some((p) => p.source === photo.source || p.src === photo.src),
      );
      const choice = available[0];
      if (choice) gallery.push(choice);
      if (gallery.length === 3) break;
    }
    // 只在入选的景点之间错开各行程的首图，不让低排名景点挤走代表景点。
    const first = gallery.findIndex((p) => !used.has(p.source));
    if (first > 0) gallery.unshift(...gallery.splice(first, 1));
    if (first === -1 && gallery.length) {
      const alternate = groups
        .find((group) => group.photos.includes(gallery[0]))
        ?.photos.find(
          (photo) => !used.has(photo.source) && !gallery.some((p) => p.source === photo.source),
        );
      if (alternate) gallery[0] = alternate;
    }
    if (!gallery.length) {
      const fallback = cityPhoto(code);
      if (fallback && !failed.has(fallback.src)) gallery.push(fallback);
    }
    if (gallery.length) {
      galleries.set(trip.id, gallery);
      covers.set(trip.id, gallery[0]);
      used.add(gallery[0].source);
    }
  }
  return { covers, galleries, missing };
}

export function dayPhoto(code: string | undefined, names: (string | undefined)[]) {
  for (const name of names) {
    const first = spots[code + ':' + name]?.[0];
    if (first) return import.meta.env.BASE_URL + 'spot-covers/' + first.file;
  }
}
