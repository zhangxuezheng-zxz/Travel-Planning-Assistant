import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { ApiError } from '../common/api-error';
import type { Trip, TripList, CreateTripRequest } from '@travel/shared' with {
  'resolution-mode': 'import',
};
import type { PoolClient } from 'pg';
// 可替换持久化端口；mutation 必须在仓库锁定版本后执行。
export abstract class TripRepository {
  abstract create(ownerId: string, input: CreateTripRequest): Promise<Trip>;
  abstract get(ownerId: string, id: string): Promise<Trip>;
  /** 在调用方事务里锁住行程行并读取最新快照，供“一键关联足迹”等批处理使用。 */
  abstract readForUpdate(client: PoolClient, ownerId: string, id: string): Promise<Trip>;
  abstract list(ownerId: string, page: number, pageSize: number): Promise<TripList>;
  abstract remove(ownerId: string, id: string, revision: number): Promise<void>;
  abstract mutate(
    ownerId: string,
    id: string,
    revision: number,
    change: (trip: Trip) => Promise<Trip>,
  ): Promise<Trip>;
}
interface TripRow {
  packing_pending_count?: number;
  id: string;
  owner_id: string;
  title: string;
  city_id: string;
  revision: number;
  status: Trip['status'];
  start_date: string | null;
  end_date: string | null;
  themes: Trip['planningInput']['themes'];
  pace: Trip['planningInput']['pace'];
  daily_budget: number | null;
  transport_mode: Trip['planningInput']['transportMode'];
  schedule_mode?: 'auto' | 'free';
  selected_place_ids: string[];
  days: Trip['days'];
  activities?: Trip['activities'];
  created_at: Date;
  updated_at: Date;
}
const columns = `id, owner_id, title, city_id, revision, status, start_date::text, end_date::text,
 themes, pace, transport_mode, schedule_mode, daily_budget, selected_place_ids, days, created_at, updated_at,
 (SELECT COALESCE(jsonb_agg(jsonb_build_object(
   'id', a.id, 'title', a.title, 'notes', a.notes, 'date', a.date::text,
   'startTime', to_char(a.start_time, 'HH24:MI'), 'durationMinutes', a.duration_minutes,
   'poiId', a.poi_id, 'placeName', a.place_name, 'address', a.address, 'source', 'amap',
   'coordinates', jsonb_build_object('longitude', a.longitude, 'latitude', a.latitude, 'coordinateSystem', 'GCJ-02')
 ) ORDER BY a.date, a.start_time, a.id), '[]'::jsonb)
 FROM trip_activities a WHERE a.trip_id = trip_resources.id) AS activities`;
const baseColumns = `id, owner_id, title, city_id, revision, status, start_date::text, end_date::text,
 themes, pace, transport_mode, schedule_mode, daily_budget, created_at, updated_at`;
function map(row: TripRow): Trip {
  return {
    ...(row.packing_pending_count === undefined
      ? {}
      : { packingPendingCount: Number(row.packing_pending_count) }),
    id: row.id,
    ownerId: row.owner_id,
    title: row.title,
    dailyBudget: row.daily_budget ?? null,
    revision: row.revision,
    status: row.status,
    planningInput: {
      cityId: row.city_id,
      startDate: row.start_date,
      endDate: row.end_date,
      themes: row.themes,
      pace: row.pace,
      transportMode: row.transport_mode,
      scheduleMode: row.schedule_mode ?? 'auto',
      selectedPlaceIds: row.selected_place_ids,
    },
    days: row.days,
    activities: [...(row.activities ?? [])].sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.startTime.localeCompare(b.startTime) ||
        a.id.localeCompare(b.id),
    ),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}
@Injectable()
export class PostgresTripRepository extends TripRepository {
  constructor(private readonly db: DatabaseService) {
    super();
  }
  async create(ownerId: string, input: CreateTripRequest): Promise<Trip> {
    const result = await this.db.query<TripRow>(
      `INSERT INTO trips (owner_id, title, city_id, schedule_mode) VALUES ($1,$2,$3,'free') RETURNING ${baseColumns}`,
      [ownerId, input.title, input.cityId],
    );
    return map({ ...result.rows[0]!, selected_place_ids: [], days: [] });
  }
  async get(ownerId: string, id: string): Promise<Trip> {
    const result = await this.db.query<TripRow>(
      `SELECT ${columns} FROM trip_resources WHERE owner_id=$1 AND id=$2 AND city_id IS NOT NULL`,
      [ownerId, id],
    );
    if (!result.rows[0]) throw new ApiError('NOT_FOUND', '行程不存在', 404);
    return map(result.rows[0]);
  }
  async readForUpdate(client: PoolClient, ownerId: string, id: string): Promise<Trip> {
    const locked = await client.query<{ id: string }>(
      `SELECT id FROM trips WHERE owner_id=$1 AND id=$2 AND city_id IS NOT NULL FOR UPDATE`,
      [ownerId, id],
    );
    if (!locked.rows[0]) throw new ApiError('NOT_FOUND', '行程不存在', 404);
    // 拿到行锁后再读视图，确保看到等待期间已提交的最新日程。
    const snapshot = await client.query<TripRow>(
      `SELECT ${columns} FROM trip_resources WHERE owner_id=$1 AND id=$2`,
      [ownerId, id],
    );
    if (!snapshot.rows[0]) throw new ApiError('NOT_FOUND', '行程不存在', 404);
    return map(snapshot.rows[0]);
  }
  async list(ownerId: string, page: number, pageSize: number): Promise<TripList> {
    const count = await this.db.query<{ total: string }>(
      'SELECT count(*) AS total FROM trips WHERE owner_id=$1 AND city_id IS NOT NULL',
      [ownerId],
    );
    const result = await this.db.query<TripRow>(
      `SELECT ${columns},
       (SELECT count(*)::int FROM trip_state s,
         LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(s.state->'packing')='array' THEN s.state->'packing' ELSE '[]'::jsonb END) AS item
        WHERE s.trip_id=trip_resources.id AND s.owner_id=trip_resources.owner_id
          AND jsonb_typeof(item->'label')='string' AND btrim(item->>'label')<>''
          AND item->'packed' IS DISTINCT FROM 'true'::jsonb) AS packing_pending_count
       FROM trip_resources WHERE owner_id=$1 AND city_id IS NOT NULL ORDER BY updated_at DESC, id DESC LIMIT $2 OFFSET $3`,
      [ownerId, pageSize, (page - 1) * pageSize],
    );
    return { items: result.rows.map(map), page, pageSize, total: Number(count.rows[0]!.total) };
  }
  async mutate(
    ownerId: string,
    id: string,
    revision: number,
    change: (trip: Trip) => Promise<Trip>,
  ): Promise<Trip> {
    return this.db.transaction(async (client: PoolClient) => {
      const locked = await client.query<{ revision: number }>(
        `SELECT revision FROM trips WHERE owner_id=$1 AND id=$2 AND city_id IS NOT NULL FOR UPDATE`,
        [ownerId, id],
      );
      if (!locked.rows[0]) throw new ApiError('NOT_FOUND', '行程不存在', 404);
      if (locked.rows[0].revision !== revision)
        throw new ApiError('REVISION_CONFLICT', '行程已发生变化，请重新读取后重试', 409, {
          currentRevision: locked.rows[0].revision,
        });
      // 获得行锁后另起一次读语句，让关系表聚合看到等待期间已提交的最新版本。
      const snapshot = await client.query<TripRow>(
        `SELECT ${columns} FROM trip_resources WHERE owner_id=$1 AND id=$2`,
        [ownerId, id],
      );
      const current = map(snapshot.rows[0]!);
      const next = await change(current);
      const p = next.planningInput;
      const updated = await client.query<TripRow>(
        `UPDATE trips SET title=$4, city_id=$5, start_date=$6, end_date=$7,
        themes=$8::jsonb, pace=$9, transport_mode=$10, schedule_mode=$11,
        status=$12, daily_budget=$13, revision=revision+1, updated_at=clock_timestamp()
        WHERE owner_id=$1 AND id=$2 AND revision=$3 RETURNING ${baseColumns}`,
        [
          ownerId,
          id,
          revision,
          next.title,
          p.cityId,
          p.startDate,
          p.endDate,
          JSON.stringify(p.themes),
          p.pace,
          p.transportMode,
          p.scheduleMode ?? 'auto',
          next.status,
          next.dailyBudget ?? null,
        ],
      );
      if (!updated.rows[0]) throw new ApiError('REVISION_CONFLICT', '行程版本冲突', 409);
      await client.query('DELETE FROM trip_days WHERE trip_id=$1', [id]);
      await client.query('DELETE FROM trip_selections WHERE trip_id=$1', [id]);
      for (const [position, placeId] of p.selectedPlaceIds.entries())
        await client.query(
          'INSERT INTO trip_selections(trip_id,city_id,place_id,position) VALUES($1,$2,$3,$4)',
          [id, p.cityId, placeId, position],
        );
      for (const day of next.days) {
        await client.query('INSERT INTO trip_days(trip_id,date) VALUES($1,$2)', [id, day.date]);
        for (const item of day.items)
          await client.query(
            `INSERT INTO trip_items(trip_id,date,place_id,position,start_time,duration_minutes,travel_minutes_from_previous,travel_time_source,reason)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
            [
              id,
              day.date,
              item.placeId,
              item.position,
              item.startTime,
              item.durationMinutes,
              item.travelMinutesFromPrevious,
              item.travelTimeSource,
              item.reason,
            ],
          );
      }
      await client.query('DELETE FROM trip_activities WHERE trip_id=$1', [id]);
      for (const activity of next.activities ?? [])
        await client.query(
          `INSERT INTO trip_activities(id,trip_id,title,notes,date,start_time,duration_minutes,poi_id,place_name,address,longitude,latitude)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
          [
            activity.id,
            id,
            activity.title,
            activity.notes,
            activity.date,
            activity.startTime,
            activity.durationMinutes,
            activity.poiId,
            activity.placeName,
            activity.address,
            activity.coordinates.longitude,
            activity.coordinates.latitude,
          ],
        );
      return map({
        ...updated.rows[0],
        selected_place_ids: p.selectedPlaceIds,
        days: next.days,
        activities: next.activities,
      });
    });
  }
  async remove(ownerId: string, id: string, revision: number): Promise<void> {
    await this.db.transaction(async (client) => {
      const found = await client.query<{ revision: number }>(
        'SELECT revision FROM trips WHERE owner_id=$1 AND id=$2 AND city_id IS NOT NULL FOR UPDATE',
        [ownerId, id],
      );
      if (!found.rows[0]) throw new ApiError('NOT_FOUND', '行程不存在', 404);
      if (found.rows[0].revision !== revision)
        throw new ApiError('REVISION_CONFLICT', '行程已变化，请重新读取后删除', 409, {
          currentRevision: found.rows[0].revision,
        });
      await client.query('DELETE FROM trips WHERE owner_id=$1 AND id=$2 AND revision=$3', [
        ownerId,
        id,
        revision,
      ]);
    });
  }
}
