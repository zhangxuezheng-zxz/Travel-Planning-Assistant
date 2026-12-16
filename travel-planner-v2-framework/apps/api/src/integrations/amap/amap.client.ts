import { Inject, Injectable } from '@nestjs/common';
import { BConfig } from '../../b/config';
import { unavailable } from '../../b/errors';
import type { Coordinates } from '../../b/types';
import type { BPlaces } from '@travel/shared' with { 'resolution-mode': 'import' };
import { ApiError } from '../../common/api-error';

export const B_FETCH = Symbol('B_FETCH');
export type Fetcher = typeof fetch;
function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const aborted = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', aborted);
      resolve();
    }, ms);
    signal?.addEventListener('abort', aborted, { once: true });
  });
}
function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
function nonempty(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}
const point = (p: Coordinates) => `${p.longitude.toFixed(6)},${p.latitude.toFixed(6)}`;

function records(value: unknown) {
  return Array.isArray(value) ? value.map(record) : [];
}

function routePaths(choice: Record<string, unknown>, mode: BPlaces.RouteMode) {
  const steps =
    mode === 'transit'
      ? records(choice.segments).flatMap((segment) => [
          ...records(record(segment.walking).steps),
          records(record(segment.bus).buslines)[0] ?? {},
          record(segment.railway),
          record(segment.taxi),
        ])
      : records(choice.steps);
  return steps.flatMap(({ polyline }) => {
    const line = typeof polyline === 'string' ? polyline : record(polyline).polyline;
    if (typeof line !== 'string' || !line.trim()) return [];
    const points = line
      .trim()
      .split(/\s*;\s*/)
      .map((pair) => {
        const [longitude, latitude, extra] = pair.split(',');
        const lng = Number(longitude);
        const lat = Number(latitude);
        if (
          !longitude?.trim() ||
          !latitude?.trim() ||
          extra !== undefined ||
          !Number.isFinite(lng) ||
          !Number.isFinite(lat) ||
          Math.abs(lng) > 180 ||
          Math.abs(lat) > 90
        )
          return null;
        return [lng, lat] as [number, number];
      });
    return points.length >= 2 && points.every((coordinate) => coordinate !== null) ? [points] : [];
  });
}

function nonnegativeNumber(value: unknown): number | undefined {
  if ((typeof value !== 'string' && typeof value !== 'number') || String(value).trim() === '')
    return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function transitSteps(choice: Record<string, unknown>): BPlaces.TransitStep[] {
  return records(choice.segments).flatMap((segment) => {
    const steps: BPlaces.TransitStep[] = [];
    for (const mode of ['walking', 'bus', 'railway', 'taxi'] as const) {
      const raw = record(segment[mode]);
      const detail = mode === 'bus' ? (records(raw.buslines)[0] ?? {}) : raw;
      if (!Object.keys(detail).length) continue;
      const name = nonempty(detail.name);
      const departureStop = nonempty(record(detail.departure_stop).name);
      const arrivalStop = nonempty(record(detail.arrival_stop).name);
      const entrance = nonempty(record(record(detail.departure_stop).entrance).name);
      const exit = nonempty(record(record(detail.arrival_stop).exit).name);
      const serviceNotice = nonempty(detail.bus_time_tips);
      const distanceMeters = nonnegativeNumber(detail.distance);
      const seconds = nonnegativeNumber(
        record(detail.cost).duration ?? detail.duration ?? detail.drivetime,
      );
      const stopCount = nonnegativeNumber(detail.via_num);
      if (mode === 'walking' && !distanceMeters && !seconds) continue;
      if (mode === 'bus' && !name) continue;
      steps.push({
        mode,
        name: name ?? { walking: '步行', bus: '公交', railway: '火车', taxi: '出租车' }[mode],
        ...(departureStop ? { departureStop } : {}),
        ...(arrivalStop ? { arrivalStop } : {}),
        ...(entrance ? { entrance } : {}),
        ...(exit ? { exit } : {}),
        ...(serviceNotice ? { serviceNotice } : {}),
        ...(Number.isInteger(stopCount) ? { stopCount } : {}),
        ...(distanceMeters !== undefined ? { distanceMeters } : {}),
        ...(seconds !== undefined ? { durationMinutes: Math.ceil(seconds / 60) } : {}),
      });
    }
    return steps;
  });
}

/** 步行/自驾的逐段指引；instruction 缺失的步骤直接跳过，不虚构道路或时间。 */
export function routeSteps(choice: Record<string, unknown>): BPlaces.RouteStep[] {
  return records(choice.steps).flatMap((step) => {
    const instruction = nonempty(step.instruction);
    if (!instruction) return [];
    const distanceMeters = nonnegativeNumber(step.step_distance ?? step.distance);
    const seconds = nonnegativeNumber(record(step.cost).duration ?? step.duration);
    return [
      {
        instruction,
        road: nonempty(step.road_name) ?? nonempty(step.road) ?? '',
        ...(distanceMeters !== undefined ? { distanceMeters } : {}),
        ...(seconds !== undefined ? { durationMinutes: Math.ceil(seconds / 60) } : {}),
      },
    ];
  });
}

@Injectable()
export class AmapClient {
  private directionQueue: Promise<void> = Promise.resolve();
  private nextDirectionAt = 0;
  private throttledUntil = 0;
  private throttledIntervalMs = 0;
  constructor(
    private readonly config: BConfig,
    @Inject(B_FETCH) private readonly transport: Fetcher,
  ) {}
  private routeInterval() {
    const base = this.config.values.amapRouteIntervalMs ?? 500;
    return Date.now() < this.throttledUntil ? Math.max(base, this.throttledIntervalMs) : base;
  }
  /** 共享排队覆盖地图预览、详情和重排；取消的请求不占用后续发出时隙。 */
  private paceDirection(signal?: AbortSignal) {
    const job = this.directionQueue.then(async () => {
      signal?.throwIfAborted();
      while (this.nextDirectionAt > Date.now())
        await wait(this.nextDirectionAt - Date.now(), signal);
      this.nextDirectionAt = Date.now() + this.routeInterval();
    });
    this.directionQueue = job.catch(() => {});
    if (!signal) return job;
    return new Promise<void>((resolve, reject) => {
      if (signal.aborted) {
        reject(signal.reason);
        return;
      }
      const aborted = () => reject(signal.reason);
      signal.addEventListener('abort', aborted, { once: true });
      job.then(resolve, reject).finally(() => signal.removeEventListener('abort', aborted));
    });
  }

  private async request(path: string, parameters: Record<string, string>, signal?: AbortSignal) {
    if (!this.config.values.amapKey) unavailable('地图服务尚未配置');
    const url = new URL(path, 'https://restapi.amap.com');
    url.search = new URLSearchParams({
      ...parameters,
      key: this.config.values.amapKey,
      output: 'JSON',
    }).toString();
    const direction = path.includes('/direction/');
    for (let attempt = 0; ; attempt++) {
      try {
        if (direction) await this.paceDirection(signal);
        const timeout = AbortSignal.timeout(this.config.values.externalTimeoutMs);
        const response = await this.transport(url, {
          signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
        });
        const data = record(response.ok ? await response.json() : null);
        const limited =
          direction &&
          (response.status === 429 ||
            ['10014', '10019', '10020', '10021'].includes(String(data.infocode)));
        if (limited) {
          this.throttledIntervalMs = Math.min(5000, Math.ceil(this.routeInterval() * 2.2));
          this.throttledUntil = Date.now() + 60000;
          this.nextDirectionAt = Math.max(
            this.nextDirectionAt,
            Date.now() + this.throttledIntervalMs,
          );
          if (attempt < 2 && !signal?.aborted) {
            await wait((attempt + 1) * this.routeInterval(), signal);
            continue;
          }
          throw new ApiError(
            'AMAP_RATE_LIMITED',
            '高德路线请求频率超限，已自动重试，请稍后再试',
            503,
            { providerCode: response.status === 429 ? 'HTTP_429' : String(data.infocode) },
          );
        }
        if (direction && data.infocode === '10003')
          throw new ApiError(
            'AMAP_DAILY_QUOTA_EXCEEDED',
            '高德当日查询额度已用完，请检查高德控制台额度',
            503,
            { providerCode: '10003' },
          );
        if (
          !response.ok ||
          data.status !== '1' ||
          (data.infocode !== undefined && data.infocode !== '10000')
        )
          unavailable();
        return data;
      } catch (error) {
        if (error instanceof ApiError) throw error;
        if (
          direction &&
          (signal?.aborted ||
            (error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name)))
        )
          throw new ApiError('ROUTE_QUERY_TIMEOUT', '高德路线查询超时，请稍后重试', 503);
        unavailable();
      }
    }
  }
  async cityCenter(adcode: string) {
    const result = await this.request('/v3/config/district', {
      keywords: adcode,
      subdistrict: '0',
    });
    const city = records(result.districts).find((row) => row.adcode === adcode);
    const center = nonempty(city?.center)?.split(',').map(Number);
    if (!center || center.length !== 2 || !center.every(Number.isFinite))
      unavailable('未能取得城市中心位置');
    return { longitude: center[0], latitude: center[1] };
  }
  async nearby(center: Coordinates, radiusKm = 10) {
    const radiusMeters = Math.min(50, Math.max(1, radiusKm)) * 1000;
    const categories = { 景点: '110000', 美食: '050000', 住宿: '100000', 车站: '150500|150700' };
    const groups = await Promise.allSettled(
      Object.entries(categories).map(async ([kind, types], index) => {
        // Space category requests across the provider quota window.
        if (index) await new Promise((resolve) => setTimeout(resolve, index * 450));
        const data = await this.request('/v3/place/around', {
          location: point(center),
          types,
          radius: String(radiusMeters),
          offset: '25',
          page: '1',
          sortrule: 'distance',
        });
        return records(data.pois).flatMap((p) => {
          const position = nonempty(p.location)?.split(',').map(Number);
          const distance = Number(p.distance);
          if (
            !position ||
            position.length !== 2 ||
            !position.every(Number.isFinite) ||
            !nonempty(p.name) ||
            !nonempty(p.id) ||
            !Number.isFinite(distance) ||
            distance > radiusMeters
          )
            return [];
          return [
            {
              id: String(p.id),
              name: String(p.name),
              longitude: position[0],
              latitude: position[1],
              distance,
              kind,
              intro: nonempty(p.type)?.split(';').at(-1) || kind,
              address: nonempty(p.address) || '',
            },
          ];
        });
      }),
    );
    if (groups.every((g) => g.status === 'rejected')) unavailable('周边搜索暂时不可用');
    const rows = groups.flatMap((g) => (g.status === 'fulfilled' ? g.value : []));
    return {
      items: [...new Map(rows.map((p) => [p.id, p])).values()].sort(
        (a, b) => a.distance - b.distance,
      ),
      failed: groups.some((g) => g.status === 'rejected'),
    };
  }
  async route(
    from: Coordinates,
    to: Coordinates,
    mode: BPlaces.RouteMode,
    cityCode?: string,
    signal?: AbortSignal,
  ): Promise<number> {
    return (await this.routeDetails(from, to, mode, cityCode, signal)).durationMinutes;
  }

  async routeDetails(
    from: Coordinates,
    to: Coordinates,
    mode: BPlaces.RouteMode,
    cityCode?: string,
    signal?: AbortSignal,
    includePaths = false,
  ) {
    const paths = {
      walking: '/v5/direction/walking',
      driving: '/v5/direction/driving',
      cycling: '/v5/direction/bicycling',
      transit: '/v5/direction/transit/integrated',
    };
    let city1 = cityCode,
      city2 = cityCode;
    if (mode === 'transit' && !cityCode) {
      city1 = (await this.reverse(from, signal)).cityCode;
      city2 = (await this.reverse(to, signal)).cityCode;
      if (!city1 || !city2) unavailable('无法确定公交路线所在城市');
    }
    const data = await this.request(
      paths[mode],
      {
        origin: point(from),
        destination: point(to),
        show_fields: includePaths
          ? mode === 'transit'
            ? 'cost,polyline'
            : 'cost,navi,polyline'
          : 'cost',
        ...(mode === 'transit'
          ? { city1: city1!, city2: city2!, strategy: '8' }
          : mode === 'driving'
            ? { strategy: '38' }
            : {}),
      },
      signal,
    );
    const route = record(data.route);
    const choices = mode === 'transit' ? route.transits : route.paths;
    // 耗时、轨迹及换乘详情必须来自同一方案，不能只换一个更短的数字。
    const candidates = records(choices)
      .flatMap((choice) => {
        const raw = record(choice.cost).duration ?? choice.duration;
        if ((typeof raw !== 'string' && typeof raw !== 'number') || String(raw).trim() === '')
          return [];
        const seconds = Number(raw);
        return Number.isFinite(seconds) && seconds > 0 && seconds <= 7 * 86400
          ? [{ choice, seconds }]
          : [];
      })
      .sort(
        (a, b) =>
          a.seconds - b.seconds ||
          (nonnegativeNumber(a.choice.distance) ?? Infinity) -
            (nonnegativeNumber(b.choice.distance) ?? Infinity),
      );
    if (!candidates.length) unavailable('地图服务未返回有效路线耗时');
    const { choice: first, seconds } = candidates[0]!;
    const distanceMeters = nonnegativeNumber(first.distance);
    return {
      durationMinutes: Math.ceil(seconds / 60),
      ...(includePaths
        ? {
            ...(distanceMeters !== undefined ? { distanceMeters } : {}),
            paths: routePaths(first, mode),
            ...(mode === 'transit'
              ? { transitSteps: transitSteps(first) }
              : { steps: routeSteps(first) }),
          }
        : {}),
    };
  }
  async reverse(p: Coordinates, signal?: AbortSignal) {
    const data = await this.request(
      '/v3/geocode/regeo',
      { location: point(p), extensions: 'base' },
      signal,
    );
    const result = record(data.regeocode),
      component = record(result.addressComponent);
    const placeName = nonempty(result.formatted_address);
    if (!placeName) unavailable('无法解析地点名称');
    const adcode = nonempty(component.adcode);
    const cityCode = nonempty(component.citycode);
    return {
      placeName,
      adcode: adcode && /^\d{6}$/.test(adcode) ? adcode : undefined,
      cityCode: cityCode && /^\d{3,4}$/.test(cityCode) ? cityCode : undefined,
    };
  }
  async convertGps(longitude: number, latitude: number): Promise<Coordinates> {
    if (
      !Number.isFinite(longitude) ||
      !Number.isFinite(latitude) ||
      Math.abs(longitude) > 180 ||
      Math.abs(latitude) > 90
    )
      unavailable('原始定位坐标不合法');
    const data = await this.request('/v3/assistant/coordinate/convert', {
      locations: `${longitude.toFixed(6)},${latitude.toFixed(6)}`,
      coordsys: 'gps',
    });
    if (typeof data.locations !== 'string') unavailable('坐标转换失败');
    const pair = data.locations.split(',');
    const lng = Number(pair[0]),
      lat = Number(pair[1]);
    if (
      pair.length !== 2 ||
      pair.some((v) => !v.trim()) ||
      !Number.isFinite(lng) ||
      !Number.isFinite(lat) ||
      Math.abs(lng) > 180 ||
      Math.abs(lat) > 90
    )
      unavailable('坐标转换失败');
    return { longitude: lng, latitude: lat, coordinateSystem: 'GCJ-02' };
  }
}
