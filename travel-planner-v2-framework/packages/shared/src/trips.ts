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
  packingReminder?: import('./packing.js').PackingReminder;
  /** 出发提醒设置；尚未配置时为 null。 */
  reminders: ReminderSettings | null;
}
