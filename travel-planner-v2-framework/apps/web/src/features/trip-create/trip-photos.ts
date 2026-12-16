import type { Destination, Trip } from '@travel/shared';
import catalog from './spot-covers.json';
import { cityPhoto } from './city-photo';

const spots: Record<string, { file: string; url: string }[]> = catalog;
export type Cover = NonNullable<ReturnType<typeof cityPhoto>> & { landmark?: string };
export type RemotePhoto = { url: string; placeId: string };
export const selectionKey = (trip: Trip) =>
  [trip.id, trip.planningInput.cityId, ...trip.planningInput.selectedPlaceIds].join('|');

export function assignCovers(
  trips: Trip[],
  cities: Destination[],
  names: ReadonlyMap<string, string>,
  remote: ReadonlyMap<string, RemotePhoto[]>,
  failed: ReadonlySet<string>,
) {
  const covers = new Map<string, Cover>();
  const missing: Trip[] = [];
  const used = new Set<string>();
  const rows = trips.map((trip) => {
    const { cityId, selectedPlaceIds } = trip.planningInput;
    const code = cities.find((city) => city.id === cityId)?.adcode;
    const options: Cover[] = [];
    const groups = selectedPlaceIds.map((id) => {
      const name = names.get(id);
      return (spots[code + ':' + name] ?? []).map(({ url, file }) => ({
        src: import.meta.env.BASE_URL + 'spot-covers/' + file,
        source: url,
        credit: name + ' · 高德地图',
        landmark: name,
      }));
    });
    // 先尝试不同景点，再考虑同一景点的其他取景。
    for (let i = 0; i < 3; i++) for (const group of groups) if (group[i]) options.push(group[i]);
    const key = selectionKey(trip);
    for (const { url, placeId } of remote.get(key) ?? []) {
      if (!selectedPlaceIds.includes(placeId)) continue;
      const name = names.get(placeId);
      options.push({
        src: url,
        source: url,
        credit: (name ?? '景点') + ' · 高德地图',
        landmark: name,
      });
    }
    return { trip, code, key, options: options.filter((p) => !failed.has(p.src)) };
  });
  // 优先给选择少的行程分配，列表刷新或排序不改变结果。
  rows.sort((a, b) => a.options.length - b.options.length || a.trip.id.localeCompare(b.trip.id));
  for (const { trip, code, key, options } of rows) {
    const unique = options.find((p) => !used.has(p.source));
    const fallback = cityPhoto(code);
    if (
      !unique &&
      code &&
      trip.planningInput.selectedPlaceIds.length &&
      !remote.has(key) &&
      trip.planningInput.selectedPlaceIds.every((id) => names.has(id))
    )
      missing.push(trip);
    const photo =
      unique ?? (fallback && !used.has(fallback.source) ? fallback : (options[0] ?? fallback));
    if (photo && !failed.has(photo.src)) {
      covers.set(trip.id, photo);
      used.add(photo.source);
    }
  }
  return { covers, missing };
}

export function dayPhoto(code: string | undefined, names: (string | undefined)[]) {
  for (const name of names) {
    const first = spots[code + ':' + name]?.[0];
    if (first) return import.meta.env.BASE_URL + 'spot-covers/' + first.file;
  }
}
