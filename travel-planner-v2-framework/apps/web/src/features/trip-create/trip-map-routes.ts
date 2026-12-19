import type {
  BPlaces,
  Place,
  Trip,
  TripActivity,
  ScheduleItem,
  ScheduleDay,
  LogisticsDay,
  TripStay,
} from '@travel/shared';
import type { LocalDay } from '../../data/planner';

const dayColors = ['#107b70', '#176eae', '#bd571e', '#9c47a4', '#6261ba', '#b03961'];
export const transportNames = {
  walking: '步行',
  driving: '自驾',
  transit: '公共交通',
  cycling: '骑行',
};
export type RouteResult = BPlaces.RoutePreview | 'unavailable';

/** 距离格式化：≥1000 米显示公里，否则显示米；未知/非法返回空字符串。 */
export function formatDistanceMeters(meters: number | undefined | null): string {
  if (meters === undefined || meters === null || !Number.isFinite(meters) || meters < 0) return '';
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} 公里` : `${Math.round(meters)} 米`;
}

/** 仅用于地图和展示，不放入公共景点目录或推荐输入。 */
export function activityAsPlace(activity: TripActivity, cityId: string): Place {
  return {
    id: activity.id,
    cityId,
    name: activity.title,
    address: activity.address,
    description: activity.notes,
    category: '活动',
    source: 'amap',
    sourceUrl: '',
    verifiedAt: '',
    district: '',
    categories: [],
    excursion: false,
    suggestedDurationMinutes: activity.durationMinutes,
    openingHours: null,
    coordinates: activity.coordinates,
  };
}
export function activityScheduleItem(activity: TripActivity): ScheduleItem {
  return {
    placeId: activity.id,
    position: 0,
    startTime: activity.startTime,
    durationMinutes: activity.durationMinutes,
    travelMinutesFromPrevious: 0,
    travelTimeSource: 'none',
    reason: activity.notes,
  };
}

export function savedOrder(trip: Trip): LocalDay[] {
  return trip.days.map(({ date, items }) => ({
    date,
    placeIds: [...items]
      .sort((left, right) => left.position - right.position)
      .map((item) => item.placeId),
  }));
}
export function hotelAsPlace(stay: TripStay, cityId: string): Place | null {
  if (!stay.location) return null;
  return {
    id: 'trip-stay:' + stay.id,
    cityId,
    name: stay.name,
    address: stay.address,
    description: '',
    category: '住宿',
    source: 'amap',
    sourceUrl: '',
    verifiedAt: '',
    district: '',
    categories: [],
    excursion: false,
    suggestedDurationMinutes: 0,
    openingHours: null,
    coordinates: {
      longitude: stay.location.longitude,
      latitude: stay.location.latitude,
      coordinateSystem: 'GCJ-02',
    },
  };
}

export function routeLegKey(
  mode: BPlaces.RouteMode,
  from: { placeId: string; place?: Place },
  to: { placeId: string; place?: Place },
) {
  return JSON.stringify([
    mode,
    from.placeId,
    to.placeId,
    from.place?.coordinates,
    to.place?.coordinates,
  ]);
}

export function buildDays(
  trip: Trip,
  places: Place[],
  order: LocalDay[],
  preview?: ScheduleDay[],
  defaultMode: BPlaces.RouteMode = trip.planningInput.transportMode,
  logistics: LogisticsDay[] = [],
  legModes?: ReadonlyMap<string, BPlaces.RouteMode>,
) {
  const byId = new Map(places.map((place) => [place.id, place]));
  // 排不下的景点不会出现在预览中，仍需保留原站点资料，避免地图/卡片读取空时间。
  const items = new Map(
    [...trip.days, ...(preview ?? [])].flatMap((day) =>
      day.items.map((item) => [item.placeId, item]),
    ),
  );
  let number = 0;
  return order.map((day, index) => {
    const color = dayColors[index % dayColors.length]!;
    const scheduled: (ScheduleItem & { place: Place | undefined; activity?: TripActivity })[] =
      day.placeIds.map((placeId) => ({
        ...items.get(placeId)!,
        place: byId.get(placeId),
      }));
    const activities = (trip.activities ?? [])
      .filter((item) => item.date === day.date)
      .sort((a, b) => a.startTime.localeCompare(b.startTime) || a.id.localeCompare(b.id));
    for (const activity of activities) {
      const stop = {
        ...activityScheduleItem(activity),
        activity,
        place: activityAsPlace(activity, trip.planningInput.cityId),
      };
      const index = scheduled.findIndex((item) => item.startTime > activity.startTime);
      scheduled.splice(index === -1 ? scheduled.length : index, 0, stop);
    }
    const stops = scheduled.map((stop, i) => ({
      ...stop,
      // 活动改变了前后站点，旧景点交通预留不能冒充这条新路段；真实交通在路线卡片中查询。
      ...(stop.activity || scheduled[i - 1]?.activity
        ? { travelMinutesFromPrevious: 0, travelTimeSource: 'none' as const }
        : {}),
      number: ++number,
    }));
    const context = logistics.find((item) => item.date === day.date);
    const hotel = context?.origin ? hotelAsPlace(context.origin, trip.planningInput.cityId) : null;
    const origin = hotel
      ? {
          place: hotel,
          placeId: hotel.id,
          position: -1,
          number: 0,
          startTime:
            context!.hotelDepartureTime ??
            String(Math.floor(context!.start / 60)).padStart(2, '0') +
              ':' +
              String(context!.start % 60).padStart(2, '0'),
          durationMinutes: 0,
          travelMinutesFromPrevious: 0,
          travelTimeSource: 'none' as const,
          reason: '从酒店出发',
          activity: undefined as TripActivity | undefined,
        }
      : null;
    const legs = stops.flatMap((to, position) => {
      const from = position ? stops[position - 1]! : origin;
      if (!from) return [];
      const id = JSON.stringify([day.date, from.placeId, to.placeId]);
      const mode = legModes?.get(id) ?? defaultMode;
      return [{ id, key: routeLegKey(mode, from, to), mode, from, to }];
    });
    const endHotel = context?.returnHotel
      ? hotelAsPlace(context.returnHotel, trip.planningInput.cityId)
      : null;
    const returnStop = endHotel
      ? {
          place: endHotel,
          placeId: endHotel.id,
          position: stops.length,
          number: 0,
          startTime: context?.returnArrivalTime ?? '',
          durationMinutes: 0,
          travelMinutesFromPrevious: context?.returnTransferMinutes ?? 0,
          travelTimeSource: context?.returnTransferSource ?? ('none' as const),
          reason: '返回当晚酒店',
          activity: undefined as TripActivity | undefined,
        }
      : null;
    const last = stops.at(-1);
    if (last && returnStop) {
      const id = JSON.stringify([day.date, last.placeId, returnStop.placeId]);
      const mode = legModes?.get(id) ?? defaultMode;
      legs.push({ id, mode, key: routeLegKey(mode, last, returnStop), from: last, to: returnStop });
    }
    return { date: day.date, number: index + 1, color, stops, legs, origin, returnStop };
  });
}

export function outingProgress(
  day: ReturnType<typeof buildDays>[number] | undefined,
  visited: ReadonlySet<string>,
) {
  const stops = day?.stops ?? [];
  return {
    count: stops.length,
    completed: stops.filter((stop) => visited.has(`${day?.date}:${stop.placeId}`)).length,
    next: stops.find((stop) => !visited.has(`${day?.date}:${stop.placeId}`)),
  };
}

export function summarizeRoutes(
  legs: readonly { key: string }[],
  routes: ReadonlyMap<string, RouteResult>,
) {
  let minutes = 0;
  let known = 0;
  let pending = 0;
  let estimates = 0;
  for (const { key } of legs) {
    const route = routes.get(key);
    if (route === undefined) pending++;
    else if (route !== 'unavailable') {
      minutes += route.durationMinutes;
      known++;
      if (route.source === 'estimate') estimates++;
    }
  }
  return { count: legs.length, minutes, known, pending, estimates };
}

export function formatRouteSummary(
  summary: ReturnType<typeof summarizeRoutes>,
  transport?: BPlaces.RouteMode,
) {
  const { count, minutes, known, pending, estimates } = summary;
  if (!count) return '无站间交通';
  const segments = `${count} 段${transport ? transportNames[transport] : '路线'}`;
  if (!known) return `${segments} · ${pending ? '查询中' : '暂无耗时'}`;
  const duration = `约 ${minutes} 分钟${estimates ? '（含估算）' : ''}`;
  return known === count
    ? `${segments} · ${duration}`
    : `${segments} · ${known} 段已查，${duration}`;
}

export function canCompareRoutes(summary: ReturnType<typeof summarizeRoutes>) {
  return summary.known === summary.count && summary.estimates === 0;
}

export function transitSummary(route: RouteResult | undefined) {
  if (!route || route === 'unavailable') return '';
  return (
    route.transitSteps
      ?.filter(({ mode }) => mode !== 'walking')
      .map(({ name }) => name)
      .join(' → ') ?? ''
  );
}

export function navigationUrl(
  place: Pick<Place, 'name' | 'coordinates'>,
  transport: BPlaces.RouteMode,
  from?: Place,
) {
  if (!place.coordinates || (from && !from.coordinates)) return null;
  const { longitude, latitude } = place.coordinates;
  const mode = { walking: 'walk', driving: 'car', transit: 'bus', cycling: 'ride' }[transport];
  const params = new URLSearchParams({
    from: from?.coordinates
      ? `${from.coordinates.longitude},${from.coordinates.latitude},${from.name}`
      : '',
    to: `${longitude},${latitude},${place.name}`,
    mode,
    src: 'suixinxing',
    callnative: '1',
  });
  return `https://uri.amap.com/navigation?${params}`;
}
