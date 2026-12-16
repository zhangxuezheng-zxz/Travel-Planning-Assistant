import { Injectable, Optional } from '@nestjs/common';
import type { Coordinates, ReverseLocation, RoutePreview } from '../../b/types';
import { unavailable } from '../../b/errors';
import { coordinates } from '../../b/validation';
import { PlacesService } from '../../places/places.service';
import { AmapClient } from './amap.client';
import { ApiError } from '../../common/api-error';
import { AmapRouteCacheStore } from './route-cache.store';

export function walkingEstimate(from: Coordinates, to: Coordinates): RoutePreview | null {
  const radians = (value: number) => (value * Math.PI) / 180;
  const a =
    Math.sin(radians(to.latitude - from.latitude) / 2) ** 2 +
    Math.cos(radians(from.latitude)) *
      Math.cos(radians(to.latitude)) *
      Math.sin(radians(to.longitude - from.longitude) / 2) ** 2;
  const metres = 6371000 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, a))));
  if (metres > 5000) return null;
  return {
    durationMinutes: Math.max(1, Math.ceil((metres * 1.3) / 70)),
    source: 'estimate',
    warnings: [
      {
        code: 'ROUTE_ESTIMATED',
        message:
          '短距离步行估算：直线距离 × 1.3，按每分钟 70 米计算；未核实通路、绕行和实际可达性。',
      },
    ],
  };
}
@Injectable()
export class GeoService {
  private readonly routeCache = new Map<string, { expires: number; value: RoutePreview }>();
  private readonly pendingRoutes = new Map<
    string,
    { promise: Promise<RoutePreview>; controller: AbortController; consumers: number }
  >();
  constructor(
    readonly mapClient: AmapClient,
    private readonly places: PlacesService,
    @Optional() private readonly persistent?: AmapRouteCacheStore,
  ) {}
  private routeKey(from: Coordinates, to: Coordinates, mode: string, cityCode?: string) {
    return JSON.stringify([
      mode,
      cityCode ?? '',
      from.longitude.toFixed(6),
      from.latitude.toFixed(6),
      to.longitude.toFixed(6),
      to.latitude.toFixed(6),
    ]);
  }
  peekRoute(from: Coordinates, to: Coordinates, mode: string, cityCode?: string) {
    const key = this.routeKey(from, to, mode, cityCode),
      cached = this.routeCache.get(key);
    if (!cached) return undefined;
    if (cached.expires <= Date.now()) {
      this.routeCache.delete(key);
      return undefined;
    }
    return structuredClone(cached.value);
  }
  async route(
    from: Coordinates,
    to: Coordinates,
    mode: import('@travel/shared', { with: { 'resolution-mode': 'import' } }).BPlaces.RouteMode,
    cityCode?: string,
    signal?: AbortSignal,
    includePaths = false,
  ): Promise<RoutePreview> {
    coordinates(from);
    coordinates(to);
    if (signal?.aborted) throw new ApiError('ROUTE_QUERY_TIMEOUT', '路线查询已取消或超时', 503);
    const view = (route: RoutePreview): RoutePreview =>
      includePaths
        ? structuredClone(route)
        : {
            durationMinutes: route.durationMinutes,
            source: route.source,
            warnings: structuredClone(route.warnings),
            ...(route.verifiedAt
              ? { verifiedAt: route.verifiedAt, validUntil: route.validUntil }
              : {}),
          };
    const cached = this.peekRoute(from, to, mode, cityCode);
    if (cached) return view(cached);
    const key = this.routeKey(from, to, mode, cityCode);
    let entry = this.pendingRoutes.get(key);
    if (!entry) {
      const controller = new AbortController();
      const promise = this.cachedOrFetch(
        key,
        from,
        to,
        mode,
        cityCode,
        AbortSignal.any([controller.signal, AbortSignal.timeout(60000)]),
      )
        .then((value) => {
          if (value.source === 'provider') {
            if (this.routeCache.size >= 512)
              this.routeCache.delete(this.routeCache.keys().next().value!);
            this.routeCache.set(key, {
              expires: value.validUntil ? Date.parse(value.validUntil) : Date.now() + 300000,
              value,
            });
          }
          return value;
        })
        .finally(() => {
          if (this.pendingRoutes.get(key)?.promise === promise) this.pendingRoutes.delete(key);
        });
      entry = { promise, controller, consumers: 0 };
      this.pendingRoutes.set(key, entry);
    }
    entry.consumers++;
    try {
      const value = await new Promise<RoutePreview>((resolve, reject) => {
        const aborted = () =>
          reject(new ApiError('ROUTE_QUERY_TIMEOUT', '路线查询已取消或超时', 503));
        signal?.addEventListener('abort', aborted, { once: true });
        entry!.promise
          .then(resolve, reject)
          .finally(() => signal?.removeEventListener('abort', aborted));
      });
      return view(value);
    } finally {
      entry.consumers--;
      if (!entry.consumers && this.pendingRoutes.get(key) === entry) {
        this.pendingRoutes.delete(key);
        entry.controller.abort();
      }
    }
  }
  private async cachedOrFetch(
    key: string,
    from: Coordinates,
    to: Coordinates,
    mode: import('@travel/shared', { with: { 'resolution-mode': 'import' } }).BPlaces.RouteMode,
    cityCode: string | undefined,
    signal: AbortSignal,
  ): Promise<RoutePreview> {
    const cached = await this.persistent?.get(key).catch(() => undefined);
    signal.throwIfAborted();
    if (cached && cached.validUntil && Date.parse(cached.validUntil) > Date.now()) return cached;
    const route = await this.fetchRoute(from, to, mode, cityCode, signal);
    if (route.source === 'provider') {
      const now = Date.now();
      route.verifiedAt = new Date(now).toISOString();
      route.validUntil = new Date(now + 300000).toISOString();
      await this.persistent?.put(key, route).catch(() => {});
    }
    return route;
  }
  private async fetchRoute(
    from: Coordinates,
    to: Coordinates,
    mode: import('@travel/shared', { with: { 'resolution-mode': 'import' } }).BPlaces.RouteMode,
    cityCode: string | undefined,
    signal: AbortSignal,
  ): Promise<RoutePreview> {
    try {
      // 所有消费者共享同一条包含轨迹的结果，排程和地图不会重复查相同路段。
      const details = await this.mapClient.routeDetails(from, to, mode, cityCode, signal, true);
      return {
        ...details,
        source: 'provider',
        warnings: [],
      };
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (signal?.aborted) unavailable('推荐计算超时');
      const estimate = mode === 'walking' ? walkingEstimate(from, to) : null;
      if (estimate) return estimate;
      unavailable('无法取得可靠路线估时，请稍后重试或调整交通方式');
    }
  }
  async reverse(point: Coordinates): Promise<ReverseLocation> {
    coordinates(point);
    const parsed = await this.mapClient.reverse(point);
    const city = parsed.adcode ? await this.places.cityForAdminCode(parsed.adcode) : null;
    return {
      placeName: parsed.placeName,
      cityId: city?.id ?? null,
      cityAdcode: city?.adcode ?? null,
      warnings: city
        ? []
        : [{ code: 'CITY_UNCONFIRMED', message: '暂不能确认所属支持城市，仅保留地点信息。' }],
    };
  }
}
