import type {
  RecommendationPlace,
  Trip,
  LogisticsDay,
  TripStay,
  ScheduleItem,
} from '@travel/shared' with { 'resolution-mode': 'import' };
import { spatialGroups, distance, journeyMinutes } from '@travel/shared/trip-logistics';
import type { RoutePreview, Coordinates } from '../b/types';
import { PACE_POLICY } from '../recommendations/rule-planner';
import { ApiError } from '../common/api-error';

export interface RoutingStop {
  id: string;
  coordinates: Coordinates | null;
}
export type RouteLookup = ((from: RoutingStop, to: RoutingStop) => RoutePreview) & {
  cached?: (from: RoutingStop, to: RoutingStop) => RoutePreview;
};
export const minutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
export const clock = (n: number) =>
  String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
function planningPolicy(trip: Trip) {
  const policy = PACE_POLICY[trip.planningInput.pace];
  return trip.planningInput.scheduleMode === 'free' ? { ...policy, maxPlaces: 100 } : policy;
}
export function hotelStop(stay: TripStay): RoutingStop {
  return {
    id: 'hotel:' + stay.id,
    coordinates: stay.location
      ? {
          longitude: stay.location.longitude,
          latitude: stay.location.latitude,
          coordinateSystem: 'GCJ-02',
        }
      : null,
  };
}
export function hotelForNight(stays: TripStay[], date: string) {
  return (
    stays.find(
      (s) => s.checkInDate && s.checkOutDate && s.checkInDate <= date && date < s.checkOutDate,
    ) ?? null
  );
}
const asStop = (place: RecommendationPlace): RoutingStop => ({
  id: place.id,
  coordinates: place.coordinates ?? null,
});
function nextGap(start: number, length: number, blocked: LogisticsDay['blocked']) {
  for (const b of [...blocked].sort((a, b) => a.start - b.start))
    if (start < b.end && start + length > b.start) start = b.end;
  return start;
}
/** 每次尝试插入景点都重算该日：固定活动不移动，首末酒店与全部站间交通参与预算。 */
// 先按正常节奏出发，只有排不下时才提前酒店接驳，不提前景点游览。
function evaluateAmapDay(...args: Parameters<typeof fitWindow>): ReturnType<typeof fitWindow> {
  const result = fitWindow(...args);
  const [trip, day, places, hotel, route] = args;
  if (result || !day.origin?.location || trip.planningInput.scheduleMode === 'free') return result;
  return fitWindow(trip, day, places, hotel, route, true);
}
function fitWindow(
  trip: Trip,
  date: LogisticsDay,
  selected: RecommendationPlace[],
  destination: TripStay | null,
  route: RouteLookup,
  earlyTransfer = false,
): { items: ScheduleItem[]; travelMinutes: number } | null {
  const cfg = planningPolicy(trip);
  const blocks = date.blocked.filter((b) => !b.activityId);
  const activities = (trip.activities ?? [])
    .filter((a) => a.date === date.date)
    .sort((a, b) => a.startTime.localeCompare(b.startTime) || a.id.localeCompare(b.id));
  let previous: RoutingStop | null = date.origin?.location ? hotelStop(date.origin) : null;
  const floor = date.arrivalFloor ?? 0;
  const firstActivity = activities[0] && minutes(activities[0].startTime);
  const earlyFixed = firstActivity !== undefined && firstActivity < date.start;
  let ready = earlyFixed ? floor : earlyTransfer ? Math.max(floor, date.start - 60) : date.start,
    visited = false,
    index = 0;
  const items: ScheduleItem[] = [];
  let lastWasActivity = false;
  let travelMinutes = 0;
  const hotel = destination?.location ? hotelStop(destination) : null;
  if (trip.planningInput.scheduleMode === 'free') {
    const saved = trip.days.find((day) => day.date === date.date)?.items[0];
    const target = saved ? minutes(saved.startTime) : 480;
    const earlyActivity = activities.find((activity) => minutes(activity.startTime) < target);
    const first = earlyActivity
      ? { id: earlyActivity.id, coordinates: earlyActivity.coordinates }
      : selected[0]
        ? asStop(selected[0])
        : null;
    const arrival = earlyActivity ? minutes(earlyActivity.startTime) : target;
    ready = Math.max(
      date.start,
      arrival - (previous && first ? route(previous, first).durationMinutes : 0),
    );
  }
  for (let slot = 0; slot <= activities.length; slot++) {
    const activity = activities[slot];
    const boundary: RoutingStop | null = activity
      ? { id: activity.id, coordinates: activity.coordinates }
      : hotel;
    const limit = activity ? minutes(activity.startTime) : date.end;
    while (index < selected.length) {
      const place = selected[index]!,
        node = asStop(place);
      // 连游览本身都放不下时，避免为必然失败的候选调用外部路线。
      if (
        ready + (visited ? cfg.rest : 0) + place.suggestedDurationMinutes >
        Math.min(limit, date.end)
      )
        break;
      const leg = previous ? route(previous, node) : null;
      const travel = leg?.durationMinutes ?? 0;
      const onward =
        boundary && (activity || index === selected.length - 1)
          ? route(node, boundary).durationMinutes
          : 0;
      let depart = ready + (visited ? cfg.rest : 0);
      depart = nextGap(depart, travel + place.suggestedDurationMinutes, blocks);
      const start = Math.max(date.start, depart + travel),
        finish = start + place.suggestedDurationMinutes;
      const leave = nextGap(finish + (activity ? cfg.rest : 0), onward, blocks);
      if (
        finish > date.end ||
        leave + onward > limit ||
        blocks.some((b) => start < b.end && finish > b.start)
      )
        break;
      items.push({
        placeId: place.id,
        position: items.length,
        startTime: clock(start),
        durationMinutes: place.suggestedDurationMinutes,
        travelMinutesFromPrevious: items.length ? travel : 0,
        travelTimeSource: items.length ? leg!.source : 'none',
        reason: '景点就近分天；高德实际交通耗时已用于排程，已计入已定位的酒店首末段与固定活动。',
      });
      lastWasActivity = false;
      previous = node;
      travelMinutes += travel;
      ready = finish;
      visited = true;
      index++;
    }
    if (activity) {
      const duration = previous
        ? route(previous, { id: activity.id, coordinates: activity.coordinates }).durationMinutes
        : 0;
      const depart = nextGap(ready + (visited ? cfg.rest : 0), duration, blocks);
      const start = minutes(activity.startTime),
        end = start + activity.durationMinutes;
      if (
        start < floor ||
        end > (date.departureLimit ?? 1440) ||
        depart + duration > start ||
        blocks.some((b) => start < b.end && end > b.start)
      )
        return null;
      lastWasActivity = true;
      previous = { id: activity.id, coordinates: activity.coordinates };
      travelMinutes += duration;
      ready = end;
      visited = true;
    } else if (hotel && visited && previous) {
      const duration = route(previous, hotel).durationMinutes;
      const limitHome = lastWasActivity ? (date.departureLimit ?? date.end) : date.end;
      if (nextGap(ready, duration, blocks) + duration > limitHome) return null;
      travelMinutes += duration;
    }
  }
  return index === selected.length ? { items, travelMinutes } : null;
}
export function fitAmapDay(...args: Parameters<typeof evaluateAmapDay>) {
  return evaluateAmapDay(...args)?.items ?? null;
}
function* permutations<T>(values: T[]): Generator<T[]> {
  if (values.length < 2) {
    yield values;
    return;
  }
  for (let i = 0; i < values.length; i++)
    for (const rest of permutations(values.filter((_, index) => index !== i)))
      yield [values[i]!, ...rest];
}
/** 每天最多4个景点；比较有向高德耗时，保留固定活动和酒店首末段。 */
export function bestAmapDay(
  trip: Trip,
  date: LogisticsDay,
  selected: RecommendationPlace[],
  destination: TripStay | null,
  route: RouteLookup,
  stopAtFirst = false,
) {
  let best: ReturnType<typeof evaluateAmapDay> = null;
  // 自由模式可超过4站；保留候选顺序，避免对大量站点做阶乘枚举。
  for (const order of selected.length <= 4 ? permutations(selected) : [selected]) {
    try {
      const candidate = evaluateAmapDay(trip, date, order, destination, route);
      if (candidate && (!best || candidate.travelMinutes < best.travelMinutes)) best = candidate;
      if (best && stopAtFirst) break;
    } catch (error) {
      // 可选优化不能因为新增路段查询失败而破坏已经可行的安排。
      // RouteNeeded 不是 ApiError，仍向外传递并按需查询。
      if (!(error instanceof ApiError) || !best) throw error;
    }
  }
  return best;
}
export function planAmapDays(
  trip: Trip,
  places: RecommendationPlace[],
  windows: LogisticsDay[],
  stays: TripStay[],
  route: RouteLookup,
  refine = false,
  search: PlanSearchState = { round: 0 },
) {
  if (trip.planningInput.scheduleMode === 'free') {
    const durations = new Map(
      trip.days.flatMap((day) =>
        day.items.map((item) => [item.placeId, item.durationMinutes] as const),
      ),
    );
    places = places.map((place) => ({
      ...place,
      suggestedDurationMinutes: durations.get(place.id) ?? place.suggestedDurationMinutes,
    }));
  }
  if (!refine) {
    const verified = tryCandidatePlans(trip, places, windows, stays, route, search);
    if (verified) return verified;
  }
  return solveAmapDays(trip, places, windows, stays, route, refine);
}
type PlanResult = { days: Trip['days']; unassignedPlaceIds: string[]; conflicts: string[] };
export interface PlanSearchState {
  round: number;
  proposal?: PlanResult;
}
function tryCandidatePlans(
  trip: Trip,
  places: RecommendationPlace[],
  windows: LogisticsDay[],
  stays: TripStay[],
  route: RouteLookup,
  state: PlanSearchState,
): PlanResult | null {
  const byId = new Map(places.map((place) => [place.id, place]));
  if (trip.planningInput.selectedPlaceIds.length > windows.length * planningPolicy(trip).maxPlaces)
    return null;
  const guess: RouteLookup = (from, to) => {
    let actual: RoutePreview | undefined;
    try {
      actual = route.cached?.(from, to);
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== 'OPTIONAL_ROUTE_UNCACHED') throw error;
    }
    return {
      durationMinutes:
        actual?.durationMinutes ??
        journeyMinutes(from.coordinates, to.coordinates, trip.planningInput.transportMode) ??
        45,
      source: 'estimate',
      warnings: [],
    };
  };
  guess.cached = guess;
  // 几何估算只用于挑候选，最终每条采用路段均重新走真实route验证。
  while (state.round < 3) {
    state.proposal ??= solveAmapDays(trip, places, windows, stays, guess, false);
    if (state.proposal.unassignedPlaceIds.length) {
      const origin = windows.find((day) => day.origin?.location)?.origin;
      const night = windows
        .map((day) => hotelForNight(stays, day.date))
        .find((stay) => stay?.location);
      if (!origin || !night) break;
      for (const id of state.proposal.unassignedPlaceIds.slice(0, 3)) {
        const place = byId.get(id);
        if (!place) continue;
        route(hotelStop(origin), asStop(place));
        route(asStop(place), hotelStop(night));
      }
      state.round++;
      state.proposal = undefined;
      continue;
    }
    const days: Trip['days'] = [];
    let valid = true;
    for (const [i, day] of state.proposal.days.entries()) {
      const result = fitAmapDay(
        trip,
        windows[i]!,
        day.items.map((item) => byId.get(item.placeId)!),
        hotelForNight(stays, day.date),
        route,
      );
      if (!result) {
        valid = false;
        break;
      }
      days.push({ date: day.date, items: result });
    }
    if (valid) return { days, unassignedPlaceIds: [], conflicts: [] };
    state.round++;
    state.proposal = undefined;
  }
  return null;
}
function solveAmapDays(
  trip: Trip,
  places: RecommendationPlace[],
  windows: LogisticsDay[],
  stays: TripStay[],
  route: RouteLookup,
  refine = false,
) {
  if (!refine) {
    // 优先用已有实际路线完成快速分日；缓存不足或启发式排不下时回到完整可行性排程。
    // 这一尝试不额外调用高德，也不会把“尚未查到”误判成“排不下”。
    if (route.cached) {
      try {
        const quick = fastPlanAmapDays(trip, places, windows, stays, route.cached);
        if (!quick.unassignedPlaceIds.length && !quick.conflicts.length) return quick;
      } catch (error) {
        if (!(error instanceof ApiError) || error.code !== 'OPTIONAL_ROUTE_UNCACHED') throw error;
      }
    } else {
      const quick = fastPlanAmapDays(trip, places, windows, stays, route);
      if (!quick.unassignedPlaceIds.length && !quick.conflicts.length) return quick;
    }
  }
  const cfg = planningPolicy(trip);
  const byId = new Map(places.map((p) => [p.id, p]));
  const selected = trip.planningInput.selectedPlaceIds
    .map((id) => byId.get(id))
    .filter((p): p is RecommendationPlace => !!p);
  const groups = spatialGroups(selected, windows.length, cfg.maxPlaces);
  const days = windows.map((w) => ({ date: w.date, items: [] as ScheduleItem[] }));
  const unassigned = trip.planningInput.selectedPlaceIds.filter((id) => !byId.has(id));
  for (const [groupIndex, group] of groups.entries()) {
    const pending = [...group],
      ordered: RecommendationPlace[] = [];
    let last: unknown = windows[groupIndex]?.origin?.location;
    while (pending.length) {
      let pick = 0,
        best = Infinity;
      if (last)
        pending.forEach((p, i) => {
          const cost = distance(last, p) ?? Infinity;
          if (cost < best) {
            pick = i;
            best = cost;
          }
        });
      const p = pending.splice(pick, 1)[0]!;
      ordered.push(p);
      last = p;
    }
    if (
      (refine || windows.length === 1) &&
      ordered.length <= cfg.maxPlaces &&
      !days[groupIndex]!.items.length
    ) {
      const whole = bestAmapDay(
        trip,
        windows[groupIndex]!,
        ordered,
        hotelForNight(stays, windows[groupIndex]!.date),
        route,
        true,
      );
      if (whole) {
        days[groupIndex]!.items = whole.items;
        continue;
      }
    }
    for (const place of ordered) {
      const candidates = days
        .map((d, i) => ({
          d,
          i,
          cost:
            i === groupIndex
              ? -1
              : Math.min(
                  ...d.items.map((item) => distance(byId.get(item.placeId), place) ?? 1e6),
                  1e5,
                ),
        }))
        .sort((a, b) => a.cost - b.cost || a.i - b.i);
      let saved = false;
      for (const { d, i } of candidates) {
        if (d.items.length >= cfg.maxPlaces) continue;
        const candidate = [...d.items.map((item) => byId.get(item.placeId)!), place];
        const result = bestAmapDay(
          trip,
          windows[i]!,
          candidate,
          hotelForNight(stays, d.date),
          route,
          true,
        );
        if (!result) continue;
        d.items = result.items;
        saved = true;
        break;
      }
      if (!saved) unassigned.push(place.id);
    }
  }
  const conflicts = windows
    .filter(
      (w, i) =>
        !fitAmapDay(
          trip,
          w,
          days[i]!.items.map((item) => byId.get(item.placeId)!),
          hotelForNight(stays, w.date),
          route,
        ),
    )
    .map((w) => w.date);
  // 所有日期先获得可行安排，再用剩余配额减少各日交通时间。
  // 第一种顺序就是已验证安排，优化查询失败时保留它。
  if (!unassigned.length && !conflicts.length)
    for (const [i, day] of days.entries()) {
      try {
        const result = bestAmapDay(
          trip,
          windows[i]!,
          day.items.map((item) => byId.get(item.placeId)!),
          hotelForNight(stays, day.date),
          refine ? route : (route.cached ?? route),
        );
        if (result) day.items = result.items;
      } catch (error) {
        if (!(error instanceof ApiError) || error.code !== 'OPTIONAL_ROUTE_UNCACHED') throw error;
      }
    }
  return { days, unassignedPlaceIds: unassigned, conflicts };
}

/** 先用离线坐标选分散的每日中心，再插入附近景点；只核实实际尝试采用的路段。 */
function fastPlanAmapDays(
  trip: Trip,
  places: RecommendationPlace[],
  windows: LogisticsDay[],
  stays: TripStay[],
  route: RouteLookup,
) {
  const cfg = planningPolicy(trip);
  const byId = new Map(places.map((p) => [p.id, p]));
  const pending = trip.planningInput.selectedPlaceIds
    .map((id) => byId.get(id))
    .filter((p): p is RecommendationPlace => !!p);
  const unassigned = trip.planningInput.selectedPlaceIds.filter((id) => !byId.has(id));
  const centers: RecommendationPlace[] = [];
  const origin = windows.find((day) => day.origin?.location)?.origin?.location;
  while (pending.length && centers.length < windows.length) {
    let pick = 0,
      best = -1;
    pending.forEach((p, index) => {
      const score = centers.length
        ? Math.min(...centers.map((center) => distance(center, p) ?? 0))
        : (distance(origin, p) ?? p.suggestedDurationMinutes / 60);
      if (score > best) {
        best = score;
        pick = index;
      }
    });
    centers.push(pending.splice(pick, 1)[0]!);
  }
  const ordered = [
    ...centers,
    ...pending.sort(
      (a, b) =>
        Math.min(...centers.map((p) => distance(p, a) ?? 1e6)) -
        Math.min(...centers.map((p) => distance(p, b) ?? 1e6)),
    ),
  ];
  const days = windows.map((window) => ({ date: window.date, items: [] as ScheduleItem[] }));
  if (windows.length === 1 && ordered.length <= cfg.maxPlaces) {
    const whole = bestAmapDay(
      trip,
      windows[0]!,
      ordered,
      hotelForNight(stays, windows[0]!.date),
      route,
      true,
    );
    if (whole) days[0]!.items = whole.items;
  }
  if (!days[0]?.items.length)
    for (const [index, place] of ordered.entries()) {
      const candidates = days
        .map((day, i) => ({
          day,
          i,
          cost: day.items.length
            ? Math.min(...day.items.map((item) => distance(byId.get(item.placeId), place) ?? 1e6)) +
              day.items.length * 0.5
            : index < centers.length
              ? -10000 - (windows[i]!.end - windows[i]!.start)
              : 25,
        }))
        .sort((a, b) => a.cost - b.cost || a.i - b.i);
      let saved = false;
      for (const { day, i } of candidates) {
        if (day.items.length >= cfg.maxPlaces) continue;
        const result = bestAmapDay(
          trip,
          windows[i]!,
          [...day.items.map((item) => byId.get(item.placeId)!), place],
          hotelForNight(stays, day.date),
          route,
          true,
        );
        if (result) {
          day.items = result.items;
          saved = true;
          break;
        }
      }
      if (!saved) unassigned.push(place.id);
    }
  const conflicts: string[] = [];
  for (const [i, day] of days.entries()) {
    const selected = day.items.map((item) => byId.get(item.placeId)!);
    if (!fitAmapDay(trip, windows[i]!, selected, hotelForNight(stays, day.date), route)) {
      conflicts.push(day.date);
      continue;
    }
    const improved = bestAmapDay(
      trip,
      windows[i]!,
      selected,
      hotelForNight(stays, day.date),
      route.cached ?? route,
    );
    if (improved) day.items = improved.items;
  }
  return { days, unassignedPlaceIds: unassigned, conflicts };
}
