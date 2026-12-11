import type {
  Trip,
  TripFootprintStop,
  TripFootprintStopState,
  TripFootprintsOverview,
} from '@travel/shared' with { 'resolution-mode': 'import' };
import type { ValidatedFootprintInput } from '../footprints/footprints.dto';
import type { ResolvedFootprintLocation } from '../footprints/amap-location.service';

/**
 * 行程一键关联足迹的纯规则，不访问数据库，便于单测。
 *
 * 关联只覆盖“真正排进日期”的站点：目录景点（days[].items）和行程活动（activities）。
 * 只选了但没排期的景点不算到访。
 */

export interface CityAdcodes {
  cityName: string;
  cityAdcode: string;
  provinceName: string;
  provinceAdcode: string;
}

/** 目录景点的最小字段集，由 places + destinations 联查得到。 */
export interface CatalogPlaceRow {
  id: string;
  name: string;
  address: string;
  longitude: number;
  latitude: number;
  poiId: string | null;
  cityName: string;
  cityAdcode: string;
  provinceName: string;
  provinceAdcode: string;
}

export interface TripStop {
  kind: 'place' | 'activity';
  /** places.id 或 trip_activities.id。 */
  id: string;
  date: string;
  /** 足迹里展示的地名（景点名或活动地点）。 */
  name: string;
  /** 足迹标题（景点名或用户给活动起的标题）。 */
  title: string;
  address: string;
  longitude: number;
  latitude: number;
  poiId: string | null;
  catalogPlaceId: string | null;
  cityName: string;
  cityAdcode: string;
  provinceName: string;
  provinceAdcode: string;
  /** 目录里的景点资料已经不存在；只能跳过。 */
  missing: boolean;
}

export interface FootprintCandidate {
  id: string;
  recordedOn: string;
  catalogPlaceId: string | null;
  poiId: string | null;
  placeName: string | null;
  longitude: number;
  latitude: number;
  hasMedia: boolean;
  hasJournal: boolean;
}

export interface LinkRow {
  footprintId: string;
  kind: 'place' | 'activity';
  stopId: string;
}

export interface ClassifiedStop {
  stop: TripStop;
  state: TripFootprintStopState;
  /** 已关联或可认领时命中的那条足迹。 */
  candidate: FootprintCandidate | null;
}

/** 坐标匹配容差，约 20 米；只在不掌握目录 id / POI id 时兜底。 */
const COORDINATE_TOLERANCE = 0.0002;

function clip(value: string | null | undefined, max: number): string {
  return (value ?? '').trim().slice(0, max);
}

function stopKey(kind: TripStop['kind'], id: string): string {
  return `${kind}:${id}`;
}

export function linkKey(link: LinkRow): string {
  return stopKey(link.kind, link.stopId);
}

export function stopLinkKey(stop: TripStop): string {
  return stopKey(stop.kind, stop.id);
}

/**
 * 把行程展开成待关联的站点。
 *
 * @param places 目录景点行，按 id 索引；查不到时站点标记 missing。
 * @param city 行程所在城市的行政区，供活动使用（活动创建时已校验同城）。
 */
export function collectStops(
  trip: Trip,
  places: ReadonlyMap<string, CatalogPlaceRow>,
  city: CityAdcodes,
): TripStop[] {
  const stops: TripStop[] = [];
  for (const day of trip.days) {
    for (const item of day.items) {
      const place = places.get(item.placeId);
      if (!place) {
        stops.push({
          kind: 'place',
          id: item.placeId,
          date: day.date,
          name: '',
          title: '',
          address: '',
          longitude: 0,
          latitude: 0,
          poiId: null,
          catalogPlaceId: item.placeId,
          cityName: city.cityName,
          cityAdcode: city.cityAdcode,
          provinceName: city.provinceName,
          provinceAdcode: city.provinceAdcode,
          missing: true,
        });
        continue;
      }
      stops.push({
        kind: 'place',
        id: place.id,
        date: day.date,
        name: clip(place.name, 255),
        title: clip(place.name, 120),
        address: place.address,
        longitude: place.longitude,
        latitude: place.latitude,
        poiId: place.poiId,
        catalogPlaceId: place.id,
        cityName: place.cityName,
        cityAdcode: place.cityAdcode,
        provinceName: place.provinceName,
        provinceAdcode: place.provinceAdcode,
        missing: false,
      });
    }
  }
  for (const activity of trip.activities ?? []) {
    stops.push({
      kind: 'activity',
      id: activity.id,
      date: activity.date,
      name: clip(activity.placeName, 255),
      title: clip(activity.title, 120),
      address: activity.address,
      longitude: activity.coordinates.longitude,
      latitude: activity.coordinates.latitude,
      poiId: activity.poiId,
      catalogPlaceId: null,
      cityName: city.cityName,
      cityAdcode: city.cityAdcode,
      provinceName: city.provinceName,
      provinceAdcode: city.provinceAdcode,
      missing: false,
    });
  }
  return stops;
}

/** 同日期内按目录 id → POI id → 名称+坐标的顺序认领已有足迹。 */
export function matchCandidate(
  stop: TripStop,
  candidates: readonly FootprintCandidate[],
): FootprintCandidate | null {
  const sameDay = candidates.filter((candidate) => candidate.recordedOn === stop.date);
  if (!sameDay.length) return null;
  if (stop.catalogPlaceId) {
    const byCatalog = sameDay.find((candidate) => candidate.catalogPlaceId === stop.catalogPlaceId);
    if (byCatalog) return byCatalog;
  }
  if (stop.poiId) {
    const byPoi = sameDay.find((candidate) => candidate.poiId === stop.poiId);
    if (byPoi) return byPoi;
  }
  const name = clip(stop.name, 255);
  if (!name) return null;
  return (
    sameDay.find(
      (candidate) =>
        clip(candidate.placeName, 255) === name &&
        Math.abs(Number(candidate.longitude) - stop.longitude) <= COORDINATE_TOLERANCE &&
        Math.abs(Number(candidate.latitude) - stop.latitude) <= COORDINATE_TOLERANCE,
    ) ?? null
  );
}

/**
 * 判定每个站点的最终状态。
 *
 * 优先级：已关联 > 资料缺失 > 未到日期 > 可认领 > 需新建。
 * 已关联优先于“未到日期”，避免行程改到未来后把已有足迹误判为不能关联。
 */
export function classifyStops(
  stops: readonly TripStop[],
  today: string,
  links: readonly LinkRow[],
  candidates: readonly FootprintCandidate[],
): ClassifiedStop[] {
  const byFootprint = new Map(candidates.map((candidate) => [candidate.id, candidate]));
  const linked = new Map(links.map((link) => [linkKey(link), link]));
  return stops.map((stop) => {
    const link = linked.get(stopLinkKey(stop));
    if (link) {
      return {
        stop,
        state: 'linked' as const,
        candidate: byFootprint.get(link.footprintId) ?? null,
      };
    }
    if (stop.missing) return { stop, state: 'missing' as const, candidate: null };
    if (stop.date > today) return { stop, state: 'future' as const, candidate: null };
    const candidate = matchCandidate(stop, candidates);
    return {
      stop,
      state: candidate ? ('existing' as const) : ('create' as const),
      candidate,
    };
  });
}

/** 已关联但足迹日期与行程日期不一致，需要提示用户而不是擅自改动。 */
export function hasDateDrift(classified: ClassifiedStop): boolean {
  return (
    classified.state === 'linked' &&
    classified.candidate !== null &&
    classified.candidate.recordedOn !== classified.stop.date
  );
}

export function toPublicStop(classified: ClassifiedStop): TripFootprintStop {
  return {
    kind: classified.stop.kind,
    id: classified.stop.id,
    date: classified.stop.date,
    name: classified.stop.name,
    state: classified.state,
    ...(hasDateDrift(classified) ? { dateDrift: true } : {}),
  };
}

export function summarize(
  tripId: string,
  classified: readonly ClassifiedStop[],
): TripFootprintsOverview {
  const counts: Record<TripFootprintStopState, number> = {
    linked: 0,
    existing: 0,
    create: 0,
    future: 0,
    missing: 0,
  };
  for (const item of classified) counts[item.state] += 1;
  return {
    tripId,
    total: classified.length,
    ...counts,
    stops: classified.map(toPublicStop),
  };
}

/** 行程名作为普通标签随一键关联写入；后续用户可编辑或删除。 */
export function tripTitleTag(title: string): string {
  return clip(title, 20);
}

/** 内部构造足迹输入；不经过 HTTP 校验，但字段已是合法值。 */
export function footprintInputForStop(stop: TripStop, tripTitle: string): ValidatedFootprintInput {
  const title = clip(tripTitle, 60);
  return {
    longitude: stop.longitude,
    latitude: stop.latitude,
    coordinateSystem: 'GCJ-02',
    recordedOn: stop.date,
    text: title ? `来自行程「${title}」` : '来自行程',
    title: stop.title || clip(stop.name, 120) || '行程足迹',
    tags: [tripTitleTag(tripTitle)].filter(Boolean),
    ...(stop.poiId ? { poiId: stop.poiId } : {}),
  };
}

/** 内部构造已解析地点；行政区来自目录，保证地图能点亮城市。 */
export function locationForStop(stop: TripStop): ResolvedFootprintLocation {
  return {
    placeName: stop.name || null,
    placeAddress: stop.address || null,
    poiId: stop.poiId,
    longitude: stop.longitude,
    latitude: stop.latitude,
    coordinateSystem: 'GCJ-02',
    provinceName: stop.provinceName || null,
    provinceAdcode: stop.provinceAdcode || null,
    cityName: stop.cityName || null,
    cityAdcode: stop.cityAdcode || null,
    mapLongitude: stop.longitude,
    mapLatitude: stop.latitude,
  };
}
