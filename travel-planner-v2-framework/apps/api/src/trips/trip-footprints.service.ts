import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { Trip, TripFootprintsOverview, TripFootprintsSyncResult } from '@travel/shared' with {
  'resolution-mode': 'import',
};
import { ApiError } from '../common/api-error';
import { DatabaseService } from '../database/database.service';
import { FootprintsService } from '../footprints/footprints.service';
import { currentShanghaiDate } from '../footprints/footprints.dto';
import { TripRepository } from './trip.repository';
import { TripsService } from './trips.service';
import {
  classifyStops,
  collectStops,
  footprintInputForStop,
  locationForStop,
  stopLinkKey,
  summarize,
  tripTitleTag,
  type CatalogPlaceRow,
  type CityAdcodes,
  type FootprintCandidate,
  type LinkRow,
  type TripStop,
} from './trip-footprint-rules';

interface PlaceDbRow {
  id: string;
  name: string;
  address: string;
  longitude: number;
  latitude: number;
  provider: string | null;
  external_id: string | null;
  city_name: string;
  city_adcode: string;
  province_name: string;
  province_adcode: string;
}

interface CityDbRow {
  city_name: string;
  city_adcode: string;
  province_name: string;
  province_adcode: string;
}

interface LinkDbRow {
  stop_kind: 'place' | 'activity';
  stop_id: string;
  footprint_id: string;
  day_date: string;
  auto_created: boolean;
}

interface CandidateDbRow {
  id: string;
  recorded_on: string;
  catalog_place_id: string | null;
  poi_id: string | null;
  place_name: string | null;
  longitude: number;
  latitude: number;
  has_media: boolean;
  has_journal: boolean;
}

interface LoadedLink extends LinkRow {
  dayDate: string;
  autoCreated: boolean;
}

const placeSelect = `SELECT p.id, p.name, p.address, p.longitude, p.latitude,
       p.provider, p.external_id,
       c.name AS city_name, c.adcode AS city_adcode,
       s.name AS province_name, s.adcode AS province_adcode
  FROM places p
  JOIN destinations c ON c.id = p.city_id AND c.level = 'city'
  LEFT JOIN destinations s ON s.id = c.parent_id
  WHERE p.id = ANY($1::uuid[])`;

const citySelect = `SELECT c.name AS city_name, c.adcode AS city_adcode,
       s.name AS province_name, s.adcode AS province_adcode
  FROM destinations c
  LEFT JOIN destinations s ON s.id = c.parent_id
  WHERE c.id = $1 AND c.level = 'city'`;

const linkSelect = `SELECT stop_kind, stop_id, footprint_id, day_date::text AS day_date, auto_created
  FROM trip_footprint_links
  WHERE trip_id = $1 AND owner_id = $2`;

/**
 * 足迹候选：同一天的足迹，外加已关联的脚印（可能因为改期而不在当天）。
 * 同时带出“有没有媒体/手账”，用于判断能否安全地同步日期。
 */
const candidateSelect = `SELECT f.id, f.recorded_on::text AS recorded_on, f.catalog_place_id,
       f.poi_id, f.place_name, f.longitude, f.latitude,
       EXISTS (SELECT 1 FROM footprint_media m
                WHERE m.entry_id = f.id AND m.owner_id = f.owner_id) AS has_media,
       EXISTS (SELECT 1 FROM journal_entries j
                WHERE j.footprint_id = f.id AND j.owner_id = f.owner_id) AS has_journal
  FROM footprint_entries f
  WHERE f.owner_id = $1
    AND (f.recorded_on = ANY($2::date[]) OR f.id = ANY($3::uuid[]))`;

const pruneStaleLinks = `DELETE FROM trip_footprint_links
  WHERE trip_id = $1 AND owner_id = $2
    AND NOT ((stop_kind = 'place' AND stop_id = ANY($3::uuid[]))
          OR (stop_kind = 'activity' AND stop_id = ANY($4::uuid[])))`;

const insertLink = `INSERT INTO trip_footprint_links
    (id, owner_id, trip_id, footprint_id, day_date, stop_kind, stop_id, auto_created)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
  ON CONFLICT (trip_id, stop_kind, stop_id) DO NOTHING`;

/** 只补空字段，绝不覆盖用户已经维护过的地点信息。 */
const backfillFootprint = `UPDATE footprint_entries
  SET catalog_place_id = COALESCE(catalog_place_id, $3),
      poi_id = COALESCE(poi_id, $4),
      province_name = COALESCE(province_name, $5),
      province_adcode = COALESCE(province_adcode, $6),
      city_name = COALESCE(city_name, $7),
      city_adcode = COALESCE(city_adcode, $8),
      map_longitude = COALESCE(map_longitude, $9),
      map_latitude = COALESCE(map_latitude, $10),
      updated_at = CURRENT_TIMESTAMP
  WHERE id = $1 AND owner_id = $2`;

/** 行程改期时同步已关联足迹的日期；调用前已确认没有媒体和手账。 */
const moveLinkedFootprint = `UPDATE footprint_entries
  SET recorded_on = $3,
      place_name = COALESCE(place_name, $4),
      updated_at = CURRENT_TIMESTAMP
  WHERE id = $1 AND owner_id = $2`;

/** 首次建立关联时把行程名加为普通标签；已经存在的关联不再重复补，尊重用户删除。 */
const addTripTitleTag = `UPDATE footprint_entries
  SET tags = array_append(tags, $3), updated_at = CURRENT_TIMESTAMP
  WHERE id = $1 AND owner_id = $2
    AND cardinality(tags) < 10 AND NOT ($3 = ANY(tags))`;

/**
 * 行程一键关联足迹。
 *
 * 幂等：同一行程同一站点只会有一条关联；重复点击返回统计而不是重复创建。
 * 去重：同一天已有同景点（或同 POI、同名同坐标）的足迹时只补关联。
 */
@Injectable()
export class TripFootprintsService {
  constructor(
    private readonly repository: TripRepository,
    private readonly trips: TripsService,
    private readonly footprints: FootprintsService,
    private readonly database: DatabaseService,
  ) {}

  async overview(ownerId: string, tripId: string): Promise<TripFootprintsOverview> {
    const trip = await this.trips.get(ownerId, tripId);
    this.assertPlanned(trip);
    return this.database.transaction(async (client) => {
      const stops = await this.collectStops(client, trip);
      const links = await this.loadLinks(client, ownerId, tripId);
      const candidates = await this.loadCandidates(client, ownerId, stops, links);
      return summarize(trip.id, classifyStops(stops, currentShanghaiDate(), links, candidates));
    });
  }

  async sync(ownerId: string, tripId: string): Promise<TripFootprintsSyncResult> {
    return this.database.transaction(async (client) => {
      // 与行程日程编辑共用同一把行锁：同步期间不允许改日程，反过来也一样。
      const trip = await this.repository.readForUpdate(client, ownerId, tripId);
      this.assertPlanned(trip);
      const stops = await this.collectStops(client, trip);
      await this.pruneStaleLinks(client, ownerId, trip.id, stops);
      const links = await this.loadLinks(client, ownerId, trip.id);
      const candidates = await this.loadCandidates(client, ownerId, stops, links);
      const today = currentShanghaiDate();
      const classified = classifyStops(stops, today, links, candidates);
      const linkByKey = new Map(links.map((link) => [this.keyOf(link), link]));

      let created = 0;
      let linkedExisting = 0;
      let alreadyLinked = 0;

      for (const item of classified) {
        const key = stopLinkKey(item.stop);
        if (item.state === 'linked') {
          alreadyLinked += 1;
          const link = linkByKey.get(key);
          if (link)
            await this.reconcileLinked(client, ownerId, trip.id, link, item.candidate, item.stop);
          continue;
        }
        if (item.state !== 'create' && item.state !== 'existing') continue;

        let footprintId: string;
        if (item.state === 'existing' && item.candidate) {
          footprintId = item.candidate.id;
          await this.backfill(client, ownerId, item.stop, footprintId);
          await this.addTripTitle(client, ownerId, footprintId, trip.title);
          linkedExisting += 1;
        } else {
          const entry = await this.footprints.insertEntryWithClient(
            client,
            ownerId,
            footprintInputForStop(item.stop, trip.title),
            {
              location: locationForStop(item.stop),
              catalogPlaceId: item.stop.catalogPlaceId,
            },
          );
          footprintId = entry.id;
          created += 1;
          candidates.push({
            id: entry.id,
            recordedOn: item.stop.date,
            catalogPlaceId: item.stop.catalogPlaceId,
            poiId: item.stop.poiId,
            placeName: item.stop.name,
            longitude: item.stop.longitude,
            latitude: item.stop.latitude,
            hasMedia: false,
            hasJournal: false,
          });
        }
        await client.query(insertLink, [
          randomUUID(),
          ownerId,
          trip.id,
          footprintId,
          item.stop.date,
          item.stop.kind,
          item.stop.id,
          item.state === 'create',
        ]);
        linkByKey.set(key, {
          footprintId,
          kind: item.stop.kind,
          stopId: item.stop.id,
          dayDate: item.stop.date,
          autoCreated: item.state === 'create',
        });
      }

      const finalClassified = classifyStops(stops, today, [...linkByKey.values()], candidates);
      const summary = summarize(trip.id, finalClassified);
      return { ...summary, created, linkedExisting, alreadyLinked };
    });
  }

  private assertPlanned(trip: Trip): void {
    if (trip.status !== 'planned') {
      throw new ApiError('INVALID_SCHEDULE', '请先完成行程规划，再关联足迹', 422);
    }
  }

  private async collectStops(client: PoolClient, trip: Trip): Promise<TripStop[]> {
    const placeIds = [
      ...new Set(trip.days.flatMap((day) => day.items.map((item) => item.placeId))),
    ];
    const cityResult = await client.query<CityDbRow>(citySelect, [trip.planningInput.cityId]);
    const cityRow = cityResult.rows[0];
    if (!cityRow) throw new ApiError('NOT_FOUND', '城市不存在', 404);
    const city: CityAdcodes = {
      cityName: cityRow.city_name,
      cityAdcode: cityRow.city_adcode,
      provinceName: cityRow.province_name,
      provinceAdcode: cityRow.province_adcode,
    };
    const places = new Map<string, CatalogPlaceRow>();
    if (placeIds.length) {
      const result = await client.query<PlaceDbRow>(placeSelect, [placeIds]);
      for (const row of result.rows) {
        places.set(row.id, {
          id: row.id,
          name: row.name,
          address: row.address,
          longitude: Number(row.longitude),
          latitude: Number(row.latitude),
          // provider 景点的 external_id 就是高德 POI id，可用于和手动记录的足迹去重。
          poiId: row.provider === 'amap' && row.external_id ? row.external_id.slice(0, 80) : null,
          cityName: row.city_name,
          cityAdcode: row.city_adcode,
          provinceName: row.province_name,
          provinceAdcode: row.province_adcode,
        });
      }
    }
    return collectStops(trip, places, city);
  }

  private async pruneStaleLinks(
    client: PoolClient,
    ownerId: string,
    tripId: string,
    stops: readonly TripStop[],
  ): Promise<void> {
    const placeIds = stops.filter((stop) => stop.kind === 'place').map((stop) => stop.id);
    const activityIds = stops.filter((stop) => stop.kind === 'activity').map((stop) => stop.id);
    await client.query(pruneStaleLinks, [tripId, ownerId, placeIds, activityIds]);
  }

  private async loadLinks(
    client: PoolClient,
    ownerId: string,
    tripId: string,
  ): Promise<LoadedLink[]> {
    const result = await client.query<LinkDbRow>(linkSelect, [tripId, ownerId]);
    return result.rows.map((row) => ({
      kind: row.stop_kind,
      stopId: row.stop_id,
      footprintId: row.footprint_id,
      dayDate: row.day_date,
      autoCreated: row.auto_created,
    }));
  }

  private async loadCandidates(
    client: PoolClient,
    ownerId: string,
    stops: readonly TripStop[],
    links: readonly LoadedLink[],
  ): Promise<FootprintCandidate[]> {
    const dates = [...new Set(stops.map((stop) => stop.date))];
    const linkedIds = [...new Set(links.map((link) => link.footprintId))];
    const result = await client.query<CandidateDbRow>(candidateSelect, [ownerId, dates, linkedIds]);
    return result.rows.map((row) => ({
      id: row.id,
      recordedOn: row.recorded_on,
      catalogPlaceId: row.catalog_place_id,
      poiId: row.poi_id,
      placeName: row.place_name,
      longitude: Number(row.longitude),
      latitude: Number(row.latitude),
      hasMedia: row.has_media === true,
      hasJournal: row.has_journal === true,
    }));
  }

  private keyOf(link: LinkRow): string {
    return `${link.kind}:${link.stopId}`;
  }

  /**
   * 已关联的站点：行程改期时更新关联日期；只有我们自己创建、且用户还没加
   * 媒体/手账的足迹才同步 recorded_on，避免覆盖用户加工过的记录。
   */
  private async reconcileLinked(
    client: PoolClient,
    ownerId: string,
    tripId: string,
    link: LoadedLink,
    candidate: FootprintCandidate | null,
    stop: TripStop,
  ): Promise<void> {
    if (candidate && candidate.recordedOn !== stop.date) {
      if (link.autoCreated && !candidate.hasMedia && !candidate.hasJournal) {
        await client.query(moveLinkedFootprint, [
          candidate.id,
          ownerId,
          stop.date,
          stop.name || null,
        ]);
        candidate.recordedOn = stop.date;
      }
    }
    if (link.dayDate !== stop.date) {
      await client.query(
        `UPDATE trip_footprint_links SET day_date = $3
          WHERE trip_id = $1 AND stop_kind = $2 AND stop_id = $4`,
        [tripId, stop.kind, stop.date, stop.id],
      );
    }
  }

  private async addTripTitle(
    client: PoolClient,
    ownerId: string,
    footprintId: string,
    title: string,
  ): Promise<void> {
    const tag = tripTitleTag(title);
    if (tag) await client.query(addTripTitleTag, [footprintId, ownerId, tag]);
  }

  private async backfill(
    client: PoolClient,
    ownerId: string,
    stop: TripStop,
    footprintId: string,
  ): Promise<void> {
    await client.query(backfillFootprint, [
      footprintId,
      ownerId,
      stop.catalogPlaceId,
      stop.poiId,
      stop.provinceName || null,
      stop.provinceAdcode || null,
      stop.cityName || null,
      stop.cityAdcode || null,
      stop.longitude,
      stop.latitude,
    ]);
  }
}
