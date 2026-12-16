import { Injectable } from '@nestjs/common';
import type { RecommendationPlace, Trip } from '@travel/shared' with {
  'resolution-mode': 'import',
};
import { logisticsDetails, dayWindows } from '@travel/shared/trip-logistics';
import type { RoutePreview } from '../b/types';
import { GeoService } from '../integrations/amap/geo.service';
import { PlacesService } from '../places/places.service';
import { BConfig } from '../b/config';
import { DatabaseService } from '../database/database.service';
import { TransportTicketsService } from './transport-tickets.service';
import { readStays } from './trip-stays.data';
import { ApiError } from '../common/api-error';
import type { TripPlanOptions } from './trip-plan-options';
import {
  planAmapDays,
  hotelForNight,
  hotelStop,
  minutes,
  clock,
  type RoutingStop,
  type RouteLookup,
  type PlanSearchState,
} from './amap-day-planner';
class RouteNeeded extends Error {
  constructor(
    readonly key: string,
    readonly from: RoutingStop,
    readonly to: RoutingStop,
  ) {
    super('Route needed');
  }
}
@Injectable()
export class TripLogisticsService {
  private readonly routeCache = new Map<string, { expires: number; route: RoutePreview }>();
  constructor(
    private readonly db: DatabaseService,
    private readonly tickets: TransportTicketsService,
    private readonly geo: GeoService,
    private readonly places: PlacesService,
    private readonly config: BConfig,
  ) {}
  private async inputs(trip: Trip) {
    const tickets = await this.tickets.list(trip.ownerId, trip.id);
    const state = await this.db.query<{ state: unknown }>(
      'SELECT state FROM trip_state WHERE trip_id=$1 AND owner_id=$2',
      [trip.id, trip.ownerId],
    );
    return { tickets: tickets.items, stays: readStays(state.rows[0]?.state).items };
  }
  constraints(trip: Trip) {
    return this.inputs(trip);
  }
  /** 有向坐标+方式+城市缓存；失败不缓存到其他请求，计算有总时限和配额。 */
  private async withRoutes<T>(
    trip: Trip,
    work: (read: RouteLookup) => T,
    options: TripPlanOptions = {},
  ): Promise<T> {
    const mode = trip.planningInput.transportMode;
    const city =
      mode === 'transit'
        ? await this.places.getRouteCityCode(trip.planningInput.cityId)
        : undefined;
    const timeout = AbortSignal.timeout(this.config.values.tripReplanTimeoutMs ?? 60000);
    const signal = options.signal ? AbortSignal.any([timeout, options.signal]) : timeout;
    const known = new Map<string, RoutePreview | ApiError>();
    let calls = 0;
    const checked = new Set<string>();
    const report = (key: string, route: RoutePreview) => {
      checked.add(key);
      options.onRouteValidity?.(
        route.validUntil ? Date.parse(route.validUntil) : Date.now() + 300000,
      );
      options.onProgress?.({ checkedRoutes: checked.size, fetchedRoutes: calls, phase: 'routing' });
    };
    const read: RouteLookup = (from, to) => {
      options.signal?.throwIfAborted();
      if (!from.coordinates || !to.coordinates)
        throw new ApiError(
          'LOCATION_REQUIRED',
          '站点尚未定位，无法查询真实路线，请补充高德地点',
          422,
        );
      const key = JSON.stringify([
        mode,
        trip.planningInput.cityId,
        from.coordinates,
        to.coordinates,
      ]);
      if (known.has(key)) {
        const value = known.get(key);
        if (value instanceof ApiError) throw value;
        report(key, value!);
        return value!;
      }
      const cached = this.routeCache.get(key);
      if (cached && cached.expires > Date.now()) {
        report(key, cached.route);
        return cached.route;
      }
      const shared = this.geo.peekRoute?.(from.coordinates, to.coordinates, mode, city);
      if (shared) {
        known.set(key, shared);
        report(key, shared);
        return shared;
      }
      throw new RouteNeeded(key, from, to);
    };
    read.cached = (from, to) => {
      if (!from.coordinates || !to.coordinates)
        throw new ApiError('OPTIONAL_ROUTE_UNCACHED', '可选路段尚未查询', 503);
      const key = JSON.stringify([
        mode,
        trip.planningInput.cityId,
        from.coordinates,
        to.coordinates,
      ]);
      const local = known.get(key),
        cached = this.routeCache.get(key);
      const value =
        local instanceof ApiError
          ? undefined
          : (local ??
            (cached && cached.expires > Date.now() ? cached.route : undefined) ??
            this.geo.peekRoute?.(from.coordinates, to.coordinates, mode, city));
      if (!value) throw new ApiError('OPTIONAL_ROUTE_UNCACHED', '可选路段尚未查询', 503);
      report(key, value);
      return value;
    };
    for (;;) {
      try {
        return work(read);
      } catch (error) {
        if (!(error instanceof RouteNeeded)) throw error;
        if (signal.aborted || calls >= this.config.values.maxRouteCalls) {
          known.set(
            error.key,
            new ApiError(
              signal.aborted ? 'ROUTE_QUERY_TIMEOUT' : 'ROUTE_QUERY_LIMIT',
              signal.aborted
                ? '路线查询等待超时，请稍后重试；原行程已保留'
                : '本次路线比较已达到查询上限，请减少景点后重试；原行程已保留',
              503,
            ),
          );
          continue;
        }
        calls++;
        try {
          const route = await this.geo.route(
            error.from.coordinates!,
            error.to.coordinates!,
            mode,
            city,
            signal,
          );
          if (
            route.source !== 'provider' ||
            !Number.isSafeInteger(route.durationMinutes) ||
            route.durationMinutes <= 0
          )
            throw new Error('Actual provider duration required');
          known.set(error.key, route);
          report(error.key, route);
          if (this.routeCache.size >= 512)
            this.routeCache.delete(this.routeCache.keys().next().value!);
          this.routeCache.set(error.key, {
            expires: route.validUntil ? Date.parse(route.validUntil) : Date.now() + 300000,
            route,
          });
        } catch (failure) {
          known.set(
            error.key,
            failure instanceof ApiError
              ? new ApiError(
                  failure.code,
                  failure.message + '；原行程已保留',
                  failure.getStatus(),
                  failure.details,
                )
              : new ApiError(
                  'ROUTE_UNAVAILABLE',
                  '当前站点间未取得可靠的高德路线，请重试或调整景点、交通方式；原行程已保留',
                  503,
                ),
          );
        }
      }
    }
  }
  async details(trip: Trip, places: RecommendationPlace[], options: TripPlanOptions = {}) {
    const { tickets, stays } = options.context ?? (await this.inputs(trip));
    return this.withRoutes(
      trip,
      (read) => {
        const details = logisticsDetails(trip, places, tickets, stays);
        const byId = new Map(places.map((p) => [p.id, p]));
        for (const day of details.days) {
          if (options.editedDates && !options.editedDates.has(day.date)) continue;
          day.conflicts = day.conflicts.filter(
            (message) => !message.startsWith('酒店到首站需') && !message.includes('的交通与'),
          );
          day.firstTransferMinutes = null;
          day.returnHotel = hotelForNight(stays, day.date);
          day.returnTransferMinutes = null;
          day.returnArrivalTime = null;
          day.totalTravelMinutes = 0;
          day.travelComplete = true;
          day.legs = [];
          const visits = [
            ...(trip.days.find((d) => d.date === day.date)?.items ?? []).map((i) => ({
              activity: false,
              id: i.placeId,
              name: byId.get(i.placeId)?.name ?? '景点',
              coordinates: byId.get(i.placeId)?.coordinates ?? null,
              start: minutes(i.startTime),
              end: minutes(i.startTime) + i.durationMinutes,
            })),
            ...(trip.activities ?? [])
              .filter((a) => a.date === day.date)
              .map((a) => ({
                activity: true,
                id: a.id,
                name: a.title,
                coordinates: a.coordinates,
                start: minutes(a.startTime),
                end: minutes(a.startTime) + a.durationMinutes,
              })),
          ].sort((a, b) => a.start - b.start);
          const lookup = (from: RoutingStop, to: RoutingStop) => {
            try {
              return read(from, to);
            } catch (error) {
              if (error instanceof RouteNeeded) throw error;
              day.travelComplete = false;
              const message =
                error instanceof ApiError &&
                [
                  'AMAP_RATE_LIMITED',
                  'AMAP_DAILY_QUOTA_EXCEEDED',
                  'ROUTE_QUERY_TIMEOUT',
                  'ROUTE_QUERY_LIMIT',
                ].includes(error.code)
                  ? error.message
                  : '部分高德路线暂不可用，未将缺失耗时按零计算；请重试查询或重新规划。';
              if (!day.warnings.includes(message)) day.warnings.push(message);
              return null;
            }
          };
          let previous: RoutingStop | null = day.origin?.location ? hotelStop(day.origin) : null,
            ready = Math.max(day.arrivalFloor ?? 0, visits[0]?.activity ? 0 : day.start - 60);
          const blocks = day.blocked.filter((b) => !b.activityId).sort((a, b) => b.start - a.start);
          let previousName = day.origin?.name ?? '上一站';
          if (day.origin && !day.origin.location) day.travelComplete = false;
          for (const [index, visit] of visits.entries()) {
            if (previous) {
              const route = lookup(previous, visit);
              if (route) {
                // 倒推最晚可行的接驳时间，允许早到后等候，不能把车票占用时间当作空闲。
                let latest = visit.start;
                let available = 0;
                let gapStart = ready;
                for (const block of blocks) {
                  if (block.start >= latest || block.end <= ready) continue;
                  available = Math.max(available, latest - block.end);
                  if (latest - route.durationMinutes >= block.end) {
                    gapStart = block.end;
                    break;
                  }
                  latest = Math.min(latest, block.start);
                }
                available = Math.max(available, latest - gapStart);
                const depart = latest - route.durationMinutes;
                if (index === 0 && depart >= ready) day.hotelDepartureTime = clock(depart);
                day.totalTravelMinutes += route.durationMinutes;
                day.legs.push({
                  fromName: previousName,
                  toName: visit.name,
                  durationMinutes: route.durationMinutes,
                  availableMinutes: available,
                  shortfallMinutes: Math.max(0, route.durationMinutes - available),
                  kind: index === 0 ? 'departure' : 'between',
                });
                if (index === 0) {
                  day.firstTransferMinutes = route.durationMinutes;
                  day.firstTransferSource = route.source;
                }
                if (depart < ready)
                  day.conflicts.push(
                    previousName +
                      ' → ' +
                      visit.name +
                      ' 需 ' +
                      route.durationMinutes +
                      ' 分钟，' +
                      (latest < visit.start ? '扣除车票占用后，' : '') +
                      '还差 ' +
                      (route.durationMinutes - available) +
                      ' 分钟。',
                  );
              }
            }
            previous = visit;
            previousName = visit.name;
            ready = visit.end;
          }
          if (visits.length && previous && day.returnHotel?.location) {
            const route = lookup(previous, hotelStop(day.returnHotel));
            if (route) {
              let depart = ready;
              for (const b of day.blocked
                .filter((b) => !b.activityId)
                .sort((a, b) => a.start - b.start))
                if (depart < b.end && depart + route.durationMinutes > b.start) depart = b.end;
              const arrival = depart + route.durationMinutes;
              day.returnTransferMinutes = route.durationMinutes;
              day.totalTravelMinutes += route.durationMinutes;
              const homeLimit = visits.at(-1)?.activity ? (day.departureLimit ?? day.end) : day.end;
              const available = Math.max(0, homeLimit - depart);
              day.legs.push({
                fromName: previousName,
                toName: day.returnHotel.name,
                durationMinutes: route.durationMinutes,
                availableMinutes: available,
                shortfallMinutes: Math.max(0, route.durationMinutes - available),
                kind: 'return',
              });
              day.returnTransferSource = route.source;
              day.returnArrivalTime =
                arrival < 1440 ? clock(arrival) : '次日 ' + clock(arrival % 1440);
              if (arrival > homeLimit)
                day.conflicts.push(
                  '返回酒店需' +
                    route.durationMinutes +
                    '分钟，预计 ' +
                    day.returnArrivalTime +
                    ' 抵达，需提前 ' +
                    (arrival - homeLimit) +
                    ' 分钟结束或调整接驳。',
                );
            }
          } else if (visits.length) {
            if (day.returnHotel && !day.returnHotel.location) day.travelComplete = false;
            day.warnings.push(
              day.returnHotel
                ? '当晚酒店尚未定位，暂未计入返店交通。'
                : '未安排当晚住宿，暂不生成返回酒店路线。',
            );
          }
        }
        return details;
      },
      options,
    );
  }
  async replan(trip: Trip, places: RecommendationPlace[], options: TripPlanOptions = {}) {
    const { tickets, stays } = options.context ?? (await this.inputs(trip));
    const windows = dayWindows(trip, tickets, stays);
    const search: PlanSearchState = { round: 0 };
    const plan = await this.withRoutes(
      trip,
      (read) => planAmapDays(trip, places, windows, stays, read, options.refine, search),
      options,
    );
    if (plan.unassignedPlaceIds.length || plan.conflicts.length)
      throw new ApiError(
        'LOGISTICS_CONFLICT',
        '按高德实际交通、酒店往返、交通票与固定活动时间无法安排，请减少景点或调整安排；原行程已保留',
        422,
        { placeIds: plan.unassignedPlaceIds, dates: plan.conflicts },
      );
    return { ...trip, days: plan.days };
  }
  async assertFits(trip: Trip, places: RecommendationPlace[], options: TripPlanOptions = {}) {
    const details = await this.details(trip, places, options);
    if (options.requireVerified && details.days.some((day) => !day.travelComplete))
      throw new ApiError(
        'ROUTE_UNVERIFIED',
        '部分交通尚未核实，请补充酒店定位或重试查询；原行程已保留',
        503,
      );
    const conflicts = details.days
      .filter((day) => !options.editedDates || options.editedDates.has(day.date))
      .flatMap((d) => d.conflicts.map((message) => ({ date: d.date, message })));
    if (conflicts.length)
      throw new ApiError('LOGISTICS_CONFLICT', conflicts[0].message, 422, { conflicts });
  }
}
