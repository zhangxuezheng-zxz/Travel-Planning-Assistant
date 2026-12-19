import { Injectable } from '@nestjs/common';
import { ConfigService } from '../config/config.service';
import { PlacesRepository } from '../places/places.repository';
import { TripsService } from './trips.service';
import type { Place } from '../b/types';

interface Poi {
  name: string;
  location: string;
  photos?: { url: string }[];
}

export function matchingPhotos(place: Place, pois: Poi[]) {
  // 保留括号里的分馆和站点名称，避免把“豫园(地铁站)”或另一馆区当作景点。
  const normalize = (name: string) =>
    name.replace(/[（(](?:暂停开放|暂停营业|装修中|临时关闭)[）)]/g, '').replace(/[\s（）()]/g, '');
  const name = normalize(place.name);
  for (const poi of pois) {
    const candidate = normalize(poi.name);
    if (!name || !(candidate === name || (name.length >= 3 && candidate.endsWith(name)))) continue;
    const [lng, lat] = poi.location.split(',').map(Number);
    const distance =
      Math.hypot(
        (lng - place.coordinates.longitude) * Math.cos((lat * Math.PI) / 180),
        lat - place.coordinates.latitude,
      ) * 111;
    if (!Number.isFinite(distance) || distance > 3) continue;
    const urls = (poi.photos ?? [])
      .map((p) => p.url.replace(/^http:/, 'https:'))
      .filter((url) =>
        /^https:\/\/(store\.is\.autonavi\.com|aos-comment\.amap\.com|aos-cdn-image\.amap\.com)\//.test(
          url,
        ),
      );
    if (urls.length) return [...new Set(urls)].slice(0, 3);
  }
  return [];
}

@Injectable()
export class TripCoversService {
  private readonly cache = new Map<string, { until: number; result: Promise<string[]> }>();
  private nextLookup = 0;

  constructor(
    private readonly trips: TripsService,
    private readonly places: PlacesRepository,
    private readonly config: ConfigService,
  ) {}

  async options(ownerId: string, id: string, requested?: string[]) {
    const trip = await this.trips.get(ownerId, id);
    const { cityId, selectedPlaceIds } = trip.planningInput;
    if (!this.config.values.amapWebServiceKey || !selectedPlaceIds.length) return [];
    // 只允许查询当前行程内的景点，按客户端给出的代表性顺序补图。
    const selected = new Set(selectedPlaceIds);
    const candidates = [...new Set(requested ?? selectedPlaceIds)]
      .filter((placeId) => selected.has(placeId))
      .slice(0, 6);
    if (!candidates.length) return [];
    const [city, places] = await Promise.all([
      this.places.getCity(cityId),
      this.places.getPlaces(candidates),
    ]);
    if (!city) return [];
    const options: { url: string; placeId: string }[] = [];
    let found = 0;
    for (let start = 0; start < candidates.length && found < 3;) {
      const batch = candidates.slice(start, start + 3 - found);
      start += batch.length;
      const groups = await Promise.all(
        batch.map(async (placeId) => {
          const place = places.find((p) => p.id === placeId && p.cityId === cityId);
          if (!place) return [];
          const urls = await this.lookup(place, city.adcode);
          return urls.map((url) => ({ url, placeId }));
        }),
      );
      for (const group of groups) {
        if (group.length) found++;
        options.push(...group);
      }
    }
    return options;
  }

  private lookup(place: Place, code: string) {
    const now = Date.now();
    const cached = this.cache.get(place.id);
    if (cached && cached.until > now) return cached.result;
    const wait = Math.max(0, this.nextLookup - now);
    if (wait > 3500) return Promise.resolve([]);
    this.nextLookup = now + wait + 400;
    const result = this.fetchPhotos(place, code, wait).catch(() => []);
    const entry = { until: now + 3600000, result };
    this.cache.set(place.id, entry);
    void result.then((list) => {
      if (!list.length) entry.until = now + 60000;
    });
    if (this.cache.size > 1000) this.cache.delete(this.cache.keys().next().value!);
    return result;
  }

  private async fetchPhotos(place: Place, code: string, wait: number) {
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    const url = new URL('https://restapi.amap.com/v5/place/text');
    url.search = new URLSearchParams({
      region: /^(11|12|31|50|81|82)0100$/.test(code) ? code.slice(0, 2) + '0000' : code,
      city_limit: 'true',
      keywords: place.name,
      key: this.config.values.amapWebServiceKey,
      show_fields: 'photos',
      page_size: '5',
    }).toString();
    const response = await fetch(url, { signal: AbortSignal.timeout(2200) });
    if (!response.ok) return [];
    const data = (await response.json()) as { pois?: Poi[] };
    return matchingPhotos(place, data.pois ?? []);
  }
}
