import type { StayLocation, TripStay, Trip } from './trips.js';
export interface VerifiedTripPlan {
  id: string;
  tripId: string;
  revision: number;
  preparedAt: string;
  validUntil: string;
  placeIds: string[];
}

export interface TripReplanJob {
  id: string;
  tripId: string;
  status: 'queued' | 'running' | 'saving' | 'completed' | 'failed' | 'cancelled';
  phase: 'routing' | 'validating' | 'saving';
  checkedRoutes: number;
  fetchedRoutes: number;
  startedAt: string;
  updatedAt: string;
  requestedPlaceIds?: string[];
  purpose?: 'apply' | 'prepare';
  verifiedPlan?: VerifiedTripPlan;
  result?: Trip;
  error?: { code: string; message: string; details?: Record<string, unknown> };
}

export interface TransportTicket {
  id: string;
  revision: number;
  type: 'train' | 'flight';
  /** 到达目的地、离开目的地、旅途中的接驳；明确角色，不猜测站名所在城市。 */
  role: 'arrival' | 'departure' | 'transfer';
  number: string;
  departureStation: string;
  arrivalStation: string;
  /** ISO 时间，显式带时区。当前手动录入采用北京时间。 */
  departureAt: string;
  arrivalAt: string;
  bufferMinutes: number;
  reminderEnabled: boolean;
  reminderLeadMinutes: number;
  reminderCompleted: boolean;
  completed: boolean;
}
export type TransportTicketInput = Omit<TransportTicket, 'id' | 'revision'> & {
  expectedRevision: number;
};
export interface LogisticsDay {
  date: string;
  start: number;
  end: number;
  /** 交通票限定的硬边界与酒店建议出发时间，单位为当日分钟。 */
  arrivalFloor?: number;
  departureLimit?: number;
  hotelDepartureTime?: string;
  blocked: { start: number; end: number; label: string; activityId?: string }[];
  origin: TripStay | null;
  firstTransferMinutes: number | null;
  firstTransferSource?: 'provider' | 'estimate';
  returnHotel?: TripStay | null;
  returnTransferMinutes?: number | null;
  returnTransferSource?: 'provider' | 'estimate';
  returnArrivalTime?: string | null;
  /** 高德查询到的交通总耗时；部分路线失败时不作为完整总数展示。 */
  totalTravelMinutes?: number;
  travelComplete?: boolean;
  legs?: {
    fromName: string;
    toName: string;
    durationMinutes: number;
    availableMinutes: number;
    shortfallMinutes: number;
    kind: 'departure' | 'between' | 'return';
  }[];
  conflicts: string[];
  warnings: string[];
}
export interface TripLogistics {
  tickets: TransportTicket[];
  days: LogisticsDay[];
  /** 返回住宿定位，方便地图路线使用；文字住宿不生成坐标。 */
  origins?: Record<string, StayLocation>;
}
