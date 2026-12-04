import { Injectable } from '@nestjs/common';
import { ApiError } from '../common/api-error';

export interface AtlasGeo {
  features: unknown[];
}

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const UPSTREAM_TIMEOUT_MS = 10_000;

@Injectable()
export class GeoService {
  private readonly cache = new Map<string, { data: AtlasGeo; expiresAt: number }>();

  async regions(adcode: string): Promise<AtlasGeo> {
    const cached = this.cache.get(adcode);
    if (cached && cached.expiresAt > Date.now()) return cached.data;

    const url = `https://geo.datav.aliyun.com/areas_v3/bound/${adcode}_full.json`;
    let response: Response;
    try {
      response = await fetch(url, {
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        headers: { 'user-agent': 'TravelPlanner/1.0' },
      });
    } catch {
      throw new ApiError('GEO_UNAVAILABLE', '行政区地图加载失败，请稍后重试', 502);
    }
    if (!response.ok) {
      throw new ApiError('GEO_UNAVAILABLE', `行政区地图加载失败（HTTP ${response.status}）`, 502);
    }

    let data: AtlasGeo;
    try {
      data = (await response.json()) as AtlasGeo;
    } catch {
      throw new ApiError('GEO_UNAVAILABLE', '行政区地图数据格式异常', 502);
    }
    if (!Array.isArray(data?.features) || data.features.length === 0) {
      throw new ApiError('GEO_UNAVAILABLE', '行政区地图数据格式异常', 502);
    }

    this.cache.set(adcode, { data, expiresAt: Date.now() + CACHE_TTL_MS });
    return data;
  }
}
