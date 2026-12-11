import { Injectable, Logger } from '@nestjs/common';
import type { ValidatedFootprintInput } from '../footprints/footprints.dto';
import type { ResolvedFootprintLocation } from '../footprints/amap-location.service';
import { FootprintsService } from '../footprints/footprints.service';
import { ApiError } from '../common/api-error';
import { DatabaseService } from '../database/database.service';
import { readStays } from './trip-stays.data';
import { readPackingReminder } from './packing-reminder';
import type { TripStay } from '@travel/shared' with { 'resolution-mode': 'import' };
import type { ReminderSettings, StayLocation } from '@travel/shared' with {
  'resolution-mode': 'import',
};

/**
 * 行程的“用户附加状态”：勾选去过、预约状态、住宿与行李、提醒设置。
 *
 * 这些数据原来只存在浏览器 localStorage（键名 suixin:/wander:），换设备就丢。
 * 这里集中存进 trip_state.state（jsonb），归属跟着用户走；
 * 其中“去过”会同步出一条足迹记录，避免出现两套互不相通的“去过”。
 */

export type BookingStatus = 'pending' | 'booked' | 'unnecessary';

export interface TripPackingItem {
  id: string;
  label: string;
  packed: boolean;
}

export interface TripState {
  /** `${date}:${placeId}`，行程里勾选过的“去过”。 */
  visited: string[];
  /** 同一个键 → 自动创建的足迹 id，用于取消勾选时删除。 */
  footprints: Record<string, string>;
  /** placeId → 预约状态。 */
  bookings: Record<string, BookingStatus>;
  stay: { name: string; address: string };
  /** 住宿地图坐标；未选择时为 null。 */
  stayLocation: StayLocation | null;
  stays: TripStay[];
  staysRevision: number;
  packing: TripPackingItem[];
  packingReminder: import('@travel/shared', {
    with: { 'resolution-mode': 'import' },
  }).PackingReminder;
  /** 出发提醒设置；尚未配置时为 null。 */
  reminders: ReminderSettings | null;
}

const VISIT_KEY =
  /^\d{4}-\d{2}-\d{2}:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const BOOKING_VALUES = new Set<BookingStatus>(['pending', 'booked', 'unnecessary']);
const MAX_VISITED = 200;
const MAX_PACKING = 50;
const MAX_REMINDERS_BYTES = 4000;
const MAX_STAY_POI_ID = 120;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const REMINDER_FIELDS = [
  'enabled',
  'train',
  'flight',
  'saleTime',
  'departureTime',
  'departureLeadHours',
  'flightTicketLeadDays',
  'checkInLeadMinutes',
  'completed',
] as const;

function emptyState(): TripState {
  return {
    visited: [],
    footprints: {},
    bookings: {},
    stay: { name: '', address: '' },
    stayLocation: null,
    stays: [],
    staysRevision: 0,
    packing: [],
    packingReminder: { enabled: false, remindAt: null },
    reminders: null,
  };
}

function todayInShanghai(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function bad(field: string, message: string): never {
  throw new ApiError('VALIDATION_ERROR', message, 400, { field });
}

@Injectable()
export class TripStateService {
  private readonly logger = new Logger(TripStateService.name);

  constructor(
    private readonly database: DatabaseService,
    private readonly footprints: FootprintsService,
  ) {}

  async get(ownerId: string, tripId: string): Promise<TripState> {
    await this.assertOwned(ownerId, tripId);
    const result = await this.database.query<{ state: unknown }>(
      'SELECT state FROM trip_state WHERE trip_id = $1 AND owner_id = $2',
      [tripId, ownerId],
    );
    return normalize(result.rows[0]?.state);
  }

  async save(ownerId: string, tripId: string, body: unknown): Promise<TripState> {
    await this.assertOwned(ownerId, tripId);
    if (
      isRecord(body) &&
      ('stays' in body ||
        'staysRevision' in body ||
        ('stayLocation' in body && body.stayLocation !== null))
    ) {
      throw new ApiError('VALIDATION_ERROR', '请通过住宿管理接口保存并核验住宿地点', 400);
    }
    return this.database.transaction(async (client) => {
      // 先确保行存在，再对行加锁，串行化同一行程的并发状态更新，
      // 避免两个请求修改不同字段时互相覆盖（丢失更新）。
      await client.query(
        `INSERT INTO trip_state (trip_id, owner_id, state)
         VALUES ($1, $2, '{}'::jsonb)
         ON CONFLICT (trip_id) DO NOTHING`,
        [tripId, ownerId],
      );
      const result = await client.query<{ state: unknown }>(
        'SELECT state FROM trip_state WHERE trip_id = $1 AND owner_id = $2 FOR UPDATE',
        [tripId, ownerId],
      );
      const current = normalize(result.rows[0]?.state);
      const next = merge(current, body);
      await this.syncFootprints(ownerId, next);
      await client.query(
        `UPDATE trip_state
         SET state = $3::jsonb, owner_id = $2, updated_at = current_timestamp
         WHERE trip_id = $1`,
        [tripId, ownerId, JSON.stringify(next)],
      );
      return next;
    });
  }

  private async assertOwned(ownerId: string, tripId: string): Promise<void> {
    const result = await this.database.query<{ id: string }>(
      'SELECT id FROM trips WHERE id = $1 AND owner_id = $2',
      [tripId, ownerId],
    );
    if (!result.rows[0]) {
      throw new ApiError('NOT_FOUND', '行程不存在', 404);
    }
  }

  /**
   * 勾选“去过”时补一条足迹，取消时删掉它。
   * 足迹创建失败不应让整个状态保存失败，所以逐条捕获并只记日志。
   */
  private async syncFootprints(ownerId: string, state: TripState): Promise<void> {
    const visited = new Set(state.visited);
    for (const key of [...visited]) {
      if (state.footprints[key]) continue;
      const created = await this.createFootprint(ownerId, key);
      if (created) state.footprints[key] = created;
    }
    for (const key of Object.keys(state.footprints)) {
      if (visited.has(key)) continue;
      const footprintId = state.footprints[key];
      delete state.footprints[key];
      try {
        await this.footprints.delete(ownerId, footprintId);
      } catch (error) {
        this.logger.warn(`Failed to delete footprint ${footprintId}: ${String(error)}`);
      }
    }
  }

  private async createFootprint(ownerId: string, key: string): Promise<string | null> {
    const separator = key.indexOf(':');
    const visitDate = key.slice(0, separator);
    const placeId = key.slice(separator + 1);
    const place = await this.database.query<{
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
    }>(
      `SELECT p.name, p.address, p.longitude, p.latitude, p.provider, p.external_id,
              c.name AS city_name, c.adcode AS city_adcode,
              s.name AS province_name, s.adcode AS province_adcode
         FROM places p
         JOIN destinations c ON c.id = p.city_id AND c.level = 'city'
         LEFT JOIN destinations s ON s.id = c.parent_id
        WHERE p.id = $1`,
      [placeId],
    );
    const row = place.rows[0];
    if (!row) return null;
    const recordedOn = visitDate > todayInShanghai() ? todayInShanghai() : visitDate;
    const longitude = Number(row.longitude);
    const latitude = Number(row.latitude);
    // 先认领已有足迹：同一景点同一天只能有一条记录，避免和一键关联互相制造重复。
    const existing = await this.database.query<{ id: string }>(
      `SELECT id FROM footprint_entries
        WHERE owner_id = $1 AND recorded_on = $2
          AND (catalog_place_id = $3
               OR (catalog_place_id IS NULL AND place_name = $4
                   AND abs(longitude - $5) < 0.0002 AND abs(latitude - $6) < 0.0002))
        ORDER BY CASE WHEN catalog_place_id = $3 THEN 0 ELSE 1 END, created_at
        LIMIT 1`,
      [ownerId, recordedOn, placeId, row.name, longitude, latitude],
    );
    if (existing.rows[0]) return existing.rows[0].id;
    const location: ResolvedFootprintLocation = {
      placeName: row.name,
      placeAddress: row.address,
      poiId: row.provider === 'amap' && row.external_id ? row.external_id.slice(0, 80) : null,
      longitude,
      latitude,
      coordinateSystem: 'GCJ-02',
      provinceName: row.province_name,
      provinceAdcode: row.province_adcode,
      cityName: row.city_name,
      cityAdcode: row.city_adcode,
      mapLongitude: longitude,
      mapLatitude: latitude,
    };
    const input: ValidatedFootprintInput = {
      longitude,
      latitude,
      coordinateSystem: 'GCJ-02',
      recordedOn,
      text: `${row.name}（行程打卡）`,
      tags: [],
    };
    try {
      const entry = await this.footprints.createResolved(ownerId, input, {
        location,
        catalogPlaceId: placeId,
      });
      return entry.id;
    } catch (error) {
      this.logger.warn(`Failed to create footprint for ${key}: ${String(error)}`);
      return null;
    }
  }
}

/** 只接受已知字段，其它一律忽略；类型不对直接 400，避免脏数据写进 jsonb。 */
export function normalize(raw: unknown): TripState {
  const state = emptyState();
  if (!raw || typeof raw !== 'object') return state;
  const value = raw as Record<string, unknown>;
  const stays = readStays(value);
  state.stays = stays.items;
  state.staysRevision = stays.revision;

  if (Array.isArray(value.visited)) {
    for (const item of value.visited) {
      if (typeof item === 'string' && VISIT_KEY.test(item) && !state.visited.includes(item)) {
        state.visited.push(item);
      }
    }
  }
  if (value.footprints && typeof value.footprints === 'object') {
    for (const [key, id] of Object.entries(value.footprints as Record<string, unknown>)) {
      if (VISIT_KEY.test(key) && typeof id === 'string') state.footprints[key] = id;
    }
  }
  if (value.bookings && typeof value.bookings === 'object') {
    for (const [placeId, status] of Object.entries(value.bookings as Record<string, unknown>)) {
      if (typeof status === 'string' && BOOKING_VALUES.has(status as BookingStatus)) {
        state.bookings[placeId] = status as BookingStatus;
      }
    }
  }
  if (value.stay && typeof value.stay === 'object') {
    const stay = value.stay as Record<string, unknown>;
    state.stay = {
      name: typeof stay.name === 'string' ? stay.name.slice(0, 120) : '',
      address: typeof stay.address === 'string' ? stay.address.slice(0, 255) : '',
    };
  }
  state.stayLocation = readStayLocation(value.stayLocation, false);
  if (!state.stayLocation && isRecord(value.reminders)) {
    state.stayLocation = readStayLocation(
      (value.reminders as Record<string, unknown>).stayLocation,
      false,
    );
  }
  if (Array.isArray(value.packing)) {
    for (const item of value.packing.slice(0, MAX_PACKING)) {
      if (!item || typeof item !== 'object') continue;
      const entry = item as Record<string, unknown>;
      if (typeof entry.id !== 'string' || typeof entry.label !== 'string') continue;
      state.packing.push({
        id: entry.id.slice(0, 60),
        label: entry.label.slice(0, 60),
        packed: entry.packed === true,
      });
    }
  }
  state.reminders = readReminders(value.reminders, false);
  state.packingReminder = readPackingReminder(value.packingReminder);
  return state;
}

/** 局部更新：只取传来的部分，其它保留现有值。 */
export function merge(current: TripState, body: unknown): TripState {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    bad('body', '请求体必须是对象');
  }
  const patch = body as Record<string, unknown>;
  const next: TripState = {
    visited: [...current.visited],
    footprints: { ...current.footprints },
    bookings: { ...current.bookings },
    stay: { ...current.stay },
    stayLocation: current.stayLocation,
    stays: current.stays,
    staysRevision: current.staysRevision,
    packing: [...current.packing],
    packingReminder: current.packingReminder,
    reminders: current.reminders,
  };

  if ('visited' in patch) {
    if (!Array.isArray(patch.visited) || patch.visited.length > MAX_VISITED) {
      bad('visited', `visited 必须是数组，且不超过 ${MAX_VISITED} 项`);
    }
    const visited: string[] = [];
    for (const item of patch.visited) {
      if (typeof item !== 'string' || !VISIT_KEY.test(item)) {
        bad('visited', 'visited 的每一项必须是「日期:景点ID」');
      }
      if (!visited.includes(item)) visited.push(item);
    }
    next.visited = visited;
  }

  if ('bookings' in patch) {
    if (!patch.bookings || typeof patch.bookings !== 'object' || Array.isArray(patch.bookings)) {
      bad('bookings', 'bookings 必须是对象');
    }
    const bookings: Record<string, BookingStatus> = {};
    for (const [placeId, status] of Object.entries(patch.bookings as Record<string, unknown>)) {
      if (typeof status !== 'string' || !BOOKING_VALUES.has(status as BookingStatus)) {
        bad('bookings', '预约状态只能是 pending、booked 或 unnecessary');
      }
      bookings[placeId] = status as BookingStatus;
    }
    next.bookings = bookings;
  }

  if ('stay' in patch) {
    const stay = patch.stay;
    if (!stay || typeof stay !== 'object' || Array.isArray(stay)) bad('stay', 'stay 必须是对象');
    const value = stay as Record<string, unknown>;
    next.stay = {
      name: readText(value.name, 'stay.name', 120),
      address: readText(value.address, 'stay.address', 255),
    };
    if (!current.stays.length) next.stays = readStays({ stay: next.stay }).items;
  }

  if ('stayLocation' in patch) {
    next.stayLocation = readStayLocation(patch.stayLocation, true);
  }

  if ('packing' in patch) {
    if (!Array.isArray(patch.packing) || patch.packing.length > MAX_PACKING) {
      bad('packing', `packing 必须是数组，且不超过 ${MAX_PACKING} 项`);
    }
    next.packing = patch.packing.map((item, index) => {
      if (!item || typeof item !== 'object') bad('packing', '行李条目格式不正确');
      const entry = item as Record<string, unknown>;
      if (typeof entry.label !== 'string' || !entry.label.trim()) {
        bad('packing', `第 ${index + 1} 条行李缺少名称`);
      }
      return {
        id: typeof entry.id === 'string' && entry.id ? entry.id : `item-${index + 1}`,
        label: entry.label.trim().slice(0, 60),
        packed: entry.packed === true,
      };
    });
  }

  if ('reminders' in patch) {
    next.reminders = readReminders(patch.reminders, true);
  }

  return next;
}

function readText(value: unknown, field: string, max: number): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') bad(field, `${field} 必须是字符串`);
  if (value.length > max) bad(field, `${field} 最多 ${max} 字`);
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 校验住宿坐标；宽松模式下非法值回退 null，严格模式下直接 400。 */
function readStayLocation(value: unknown, strict: boolean): StayLocation | null {
  if (value === null || value === undefined) return null;
  if (!isRecord(value)) {
    if (strict) bad('stayLocation', 'stayLocation 必须是对象或 null');
    return null;
  }
  const raw = value as Record<string, unknown>;
  const longitude = Number(raw.longitude);
  const latitude = Number(raw.latitude);
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    if (strict) bad('stayLocation.longitude', '经度必须在 -180 到 180 之间');
    return null;
  }
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    if (strict) bad('stayLocation.latitude', '纬度必须在 -90 到 90 之间');
    return null;
  }
  return {
    poiId: typeof raw.poiId === 'string' ? raw.poiId.slice(0, MAX_STAY_POI_ID) : null,
    name: typeof raw.name === 'string' ? raw.name.trim().slice(0, 120) : '',
    address: typeof raw.address === 'string' ? raw.address.trim().slice(0, 255) : '',
    longitude,
    latitude,
  };
}

/** 校验提醒设置；只有对象里存在提醒字段时才视为有效提醒，否则返回 null（兼容旧的 {stayLocation}）。 */
function readReminders(value: unknown, strict: boolean): ReminderSettings | null {
  if (value === null || value === undefined) return null;
  if (!isRecord(value)) {
    if (strict) bad('reminders', 'reminders 必须是对象或 null');
    return null;
  }
  const raw = value as Record<string, unknown>;
  if (!REMINDER_FIELDS.some((field) => field in raw)) return null;
  if (JSON.stringify(raw).length > MAX_REMINDERS_BYTES) {
    if (strict) bad('reminders', '提醒设置内容过大');
    return null;
  }
  return {
    enabled: raw.enabled === true,
    train: raw.train === true,
    flight: raw.flight === true,
    saleTime:
      typeof raw.saleTime === 'string' && TIME_PATTERN.test(raw.saleTime) ? raw.saleTime : '08:00',
    departureTime:
      typeof raw.departureTime === 'string' && TIME_PATTERN.test(raw.departureTime)
        ? raw.departureTime
        : '09:00',
    departureLeadHours:
      typeof raw.departureLeadHours === 'number' && [1, 2, 3, 4].includes(raw.departureLeadHours)
        ? raw.departureLeadHours
        : 2,
    flightTicketLeadDays:
      typeof raw.flightTicketLeadDays === 'number' &&
      Number.isInteger(raw.flightTicketLeadDays) &&
      raw.flightTicketLeadDays >= 1 &&
      raw.flightTicketLeadDays <= 180
        ? raw.flightTicketLeadDays
        : 30,
    checkInLeadMinutes:
      typeof raw.checkInLeadMinutes === 'number' &&
      [60, 90, 120, 180, 240].includes(raw.checkInLeadMinutes)
        ? raw.checkInLeadMinutes
        : 120,
    completed: Array.isArray(raw.completed)
      ? raw.completed.filter((item): item is string => typeof item === 'string').slice(0, 500)
      : [],
  };
}
