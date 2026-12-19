export type Theme = 'history' | 'nature' | 'landmark' | 'art' | 'family' | 'local';
export type TripPace = 'relaxed' | 'standard' | 'intensive';
export type TransportMode = 'walking' | 'transit' | 'driving';
export interface DraftPlanningInput {
  cityId: string;
  startDate: string | null;
  endDate: string | null;
  themes: Theme[];
  pace: TripPace;
  transportMode: TransportMode;
  /** auto：按节奏预算排程；free：允许自定义每日起止和单个景点时长。 */
  scheduleMode?: 'auto' | 'free';
  selectedPlaceIds: string[];
}
export interface ScheduleItem {
  placeId: string;
  position: number;
  startTime: string;
  durationMinutes: number;
  travelMinutesFromPrevious: number;
  travelTimeSource: 'none' | 'provider' | 'estimate';
  reason: string;
}
export interface ScheduleDay {
  date: string;
  items: ScheduleItem[];
}
export interface Trip {
  /** 本次行程的人均每日预算，单位为元。 */
  dailyBudget?: number | null;
  /** 行程列表中已加入清单但尚未装好的物品数量。 */
  packingPendingCount?: number;
  id: string;
  ownerId: string;
  title: string;
  revision: number;
  status: 'draft' | 'planned';
  planningInput: DraftPlanningInput;
  days: ScheduleDay[];
  /** 用户安排的高德地点活动，独立于数据库景点与自动推荐。 */
  activities?: TripActivity[];
  createdAt: string;
  updatedAt: string;
}
export interface TripActivity {
  id: string;
  title: string;
  notes: string;
  date: string;
  startTime: string;
  durationMinutes: number;
  poiId: string;
  placeName: string;
  address: string;
  coordinates: { longitude: number; latitude: number; coordinateSystem: 'GCJ-02' };
  source: 'amap';
}
export interface TripActivityInput {
  expectedRevision: number;
  title: string;
  notes: string;
  date: string;
  startTime: string;
  durationMinutes: number;
  poiId: string;
}
export interface CreateTripRequest {
  title: string;
  cityId: string;
}
export interface UpdateTripRequest {
  dailyBudget?: number | null;
  expectedRevision: number;
  title?: string;
  planningInput?: Partial<Omit<DraftPlanningInput, 'selectedPlaceIds'>>;
  acknowledgeScheduleReset?: boolean;
}
export interface UpdateTripSelectionsRequest {
  expectedRevision: number;
  placeIds: string[];
  acknowledgeScheduleReset?: boolean;
}
export interface TripList {
  items: Trip[];
  page: number;
  pageSize: number;
  total: number;
}

/** 行程的用户附加状态（与当天安排无关）：去过、预约、住宿、行李、提醒。 */
export type TripBookingStatus = 'pending' | 'booked' | 'unnecessary';

export interface TripPackingItem {
  id: string;
  label: string;
  packed: boolean;
}

export interface StayLocation {
  /** 高德 POI id；手动输入住宿信息时可以为 null。 */
  poiId: string | null;
  name: string;
  address: string;
  longitude: number;
  latitude: number;
}

export interface TripStay {
  id: string;
  name: string;
  address: string;
  /** 入住日包含，退房日不计为住宿夜晚。旧记录待补日期时为 null。 */
  checkInDate: string | null;
  checkOutDate: string | null;
  location: StayLocation | null;
}

export interface TripStayInput {
  expectedRevision: number;
  name: string;
  address: string;
  checkInDate: string;
  checkOutDate: string;
  /** 只提交 POI ID；名称、地址、坐标由服务端核验。null 表示仅保存文字。 */
  poiId: string | null;
}

export interface TripStayList {
  items: TripStay[];
  revision: number;
}

export interface ReminderSettings {
  enabled: boolean;
  train: boolean;
  flight: boolean;
  saleTime: string;
  departureTime: string;
  departureLeadHours: number;
  flightTicketLeadDays: number;
  checkInLeadMinutes: number;
  completed: string[];
}

export interface TripStateDocument {
  /** `${date}:${placeId}`，行程里勾选过的“去过”。 */
  visited: string[];
  /** 同一个键 → 自动创建的足迹 id。 */
  footprints: Record<string, string>;
  bookings: Record<string, TripBookingStatus>;
  stay: { name: string; address: string };
  /** 住宿地图坐标；未选择时为 null。 */
  stayLocation: StayLocation | null;
  stays: TripStay[];
  staysRevision: number;
  packing: TripPackingItem[];
  /** 出发提醒设置；尚未配置时为 null。 */
  reminders: ReminderSettings | null;
}

/**
 * 行程站点与足迹的关联状态（一键关联用）。
 *
 * - `linked`：已经存在关联记录；
 * - `existing`：还没有关联，但同地点同日期已有足迹，点击后会“认领”而不是新建；
 * - `create`：还没有任何足迹，点击后会新建；
 * - `future`：日期还没到，不能提前记为到访；
 * - `missing`：景点资料已不存在，无法关联。
 */
export type TripFootprintStopState = 'linked' | 'existing' | 'create' | 'future' | 'missing';

export type TripFootprintStopKind = 'place' | 'activity';

export interface TripFootprintStop {
  kind: TripFootprintStopKind;
  /** 目录景点 id 或行程活动 id；仅用于前端匹配，不用于拼 URL。 */
  id: string;
  /** `YYYY-MM-DD`，行程里这一站的日期。 */
  date: string;
  name: string;
  state: TripFootprintStopState;
  /** 已关联，但足迹的 recordedOn 与行程日期不一致。 */
  dateDrift?: boolean;
}

export interface TripFootprintsOverview {
  tripId: string;
  total: number;
  linked: number;
  existing: number;
  create: number;
  future: number;
  missing: number;
  stops: TripFootprintStop[];
}

export interface TripFootprintsSyncResult extends TripFootprintsOverview {
  /** 本次新建的足迹条数。 */
  created: number;
  /** 本次认领的已有足迹条数。 */
  linkedExisting: number;
  /** 本次之前就已经关联、本次没有改动的条数。 */
  alreadyLinked: number;
}
