import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { TripStay, TripStayInput, TripStayList } from '@travel/shared' with {
  'resolution-mode': 'import',
};
import { DatabaseService } from '../database/database.service';
import { AmapLocationService } from '../footprints/amap-location.service';
import { ApiError } from '../common/api-error';
import { sameActivityCity } from './trip-activities.service';
import { readStays } from './trip-stays.data';

interface StayTrip {
  id: string;
  city_id: string;
  start_date: string | null;
  end_date: string | null;
  adcode: string;
}

@Injectable()
export class TripStaysService {
  constructor(
    private readonly db: DatabaseService,
    private readonly amap: AmapLocationService,
  ) {}

  private async owned(owner: string, id: string) {
    const result = await this.db.query<StayTrip>(
      `SELECT t.id,t.city_id,t.start_date::text,t.end_date::text,d.adcode FROM trips t
       JOIN destinations d ON d.id=t.city_id WHERE t.id=$1 AND t.owner_id=$2`,
      [id, owner],
    );
    if (!result.rows[0]) throw new ApiError('NOT_FOUND', '行程不存在', 404);
    return result.rows[0];
  }
  async list(owner: string, id: string): Promise<TripStayList> {
    await this.owned(owner, id);
    const found = await this.db.query<{ state: unknown }>(
      'SELECT state FROM trip_state WHERE trip_id=$1 AND owner_id=$2',
      [id, owner],
    );
    return readStays(found.rows[0]?.state);
  }
  async search(owner: string, id: string, keyword: string) {
    const trip = await this.owned(owner, id);
    return (await this.amap.searchPlaces(keyword, trip.adcode)).filter((place) =>
      sameActivityCity(trip.adcode, place.cityAdcode),
    );
  }
  async save(owner: string, id: string, input: TripStayInput, stayId?: string) {
    const trip = await this.owned(owner, id);
    const snapshot = await this.list(owner, id);
    if (snapshot.revision !== input.expectedRevision)
      throw new ApiError('REVISION_CONFLICT', '住宿信息已更新，请重新读取后重试', 409);
    const previous = snapshot.items.find((stay) => stay.id === stayId);
    if (stayId && !previous) throw new ApiError('NOT_FOUND', '住宿记录不存在', 404);
    let location: TripStay['location'] = null;
    if (input.poiId) {
      const poi = await this.amap.resolve(0, 0, 'GCJ-02', input.poiId);
      if (!sameActivityCity(trip.adcode, poi.cityAdcode))
        throw new ApiError('VALIDATION_ERROR', '请选择行程所在城市的住宿地点', 400);
      location = {
        poiId: input.poiId,
        name: poi.placeName ?? '',
        address: poi.placeAddress ?? '',
        longitude: poi.longitude,
        latitude: poi.latitude,
      };
    }
    const stay: TripStay = {
      id: stayId ?? randomUUID(),
      name: location?.name ?? input.name,
      address: location?.address ?? input.address,
      checkInDate: input.checkInDate,
      checkOutDate: input.checkOutDate,
      location,
    };
    return this.change(
      owner,
      id,
      input.expectedRevision,
      (items) => {
        if (stayId && !items.some((item) => item.id === stayId))
          throw new ApiError('NOT_FOUND', '住宿记录不存在', 404);
        return [...items.filter((item) => item.id !== stayId), stay];
      },
      trip.city_id,
    );
  }
  remove(owner: string, id: string, expected: number, stayId: string) {
    return this.change(owner, id, expected, (items) => {
      if (!items.some((item) => item.id === stayId))
        throw new ApiError('NOT_FOUND', '住宿记录不存在', 404);
      return items.filter((item) => item.id !== stayId);
    });
  }
  private change(
    owner: string,
    id: string,
    expected: number,
    update: (items: TripStay[]) => TripStay[],
    expectedCityId?: string,
  ) {
    return this.db.transaction(async (client) => {
      const trip = (
        await client.query<StayTrip>(
          'SELECT id,city_id,start_date::text,end_date::text FROM trips WHERE id=$1 AND owner_id=$2 FOR UPDATE',
          [id, owner],
        )
      ).rows[0];
      if (!trip) throw new ApiError('NOT_FOUND', '行程不存在', 404);
      if (expectedCityId !== undefined && trip.city_id !== expectedCityId)
        throw new ApiError('REVISION_CONFLICT', '行程目的地已变更，请重新读取后选择住宿地点', 409);
      await client.query(
        `INSERT INTO trip_state(trip_id,owner_id,state) VALUES($1,$2,'{}'::jsonb)
        ON CONFLICT(trip_id) DO NOTHING`,
        [id, owner],
      );
      const state = (
        await client.query<{ state: Record<string, unknown> }>(
          'SELECT state FROM trip_state WHERE trip_id=$1 AND owner_id=$2 FOR UPDATE',
          [id, owner],
        )
      ).rows[0].state;
      const current = readStays(state);
      if (current.revision !== expected)
        throw new ApiError('REVISION_CONFLICT', '住宿信息已更新，请重新读取后重试', 409);
      const items = update(current.items).sort(
        (a, b) =>
          (a.checkInDate ?? '').localeCompare(b.checkInDate ?? '') || a.id.localeCompare(b.id),
      );
      if (items.length > 30) throw new ApiError('VALIDATION_ERROR', '最多保存30段住宿', 400);
      for (const stay of items) {
        if (expectedCityId === undefined) continue;
        if (!stay.checkInDate || !stay.checkOutDate) continue;
        if (
          !trip.start_date ||
          !trip.end_date ||
          stay.checkInDate < trip.start_date ||
          stay.checkOutDate >
            new Date(Date.parse(trip.end_date) + 86400000).toISOString().slice(0, 10)
        )
          throw new ApiError(
            'INVALID_DATE_RANGE',
            '住宿日期必须在行程内，最晚可在行程结束次日退房',
            400,
          );
      }
      if (
        items.some(
          (stay) =>
            stay.checkInDate &&
            stay.checkOutDate &&
            items.some(
              (other) =>
                other.id !== stay.id &&
                other.checkInDate &&
                other.checkOutDate &&
                stay.checkInDate! < other.checkOutDate &&
                other.checkInDate < stay.checkOutDate!,
            ),
        )
      )
        throw new ApiError(
          'STAY_DATE_CONFLICT',
          '同一晚不能安排两段住宿，请调整入住与退房日期',
          409,
        );
      const revision = current.revision + 1;
      const next = {
        ...state,
        stays: items,
        staysRevision: revision,
        stay: { name: items[0]?.name ?? '', address: items[0]?.address ?? '' },
        stayLocation: items[0]?.location ?? null,
      };
      await client.query(
        'UPDATE trip_state SET state=$3::jsonb,updated_at=NOW() WHERE trip_id=$1 AND owner_id=$2',
        [id, owner, JSON.stringify(next)],
      );
      return { items, revision };
    });
  }
}
