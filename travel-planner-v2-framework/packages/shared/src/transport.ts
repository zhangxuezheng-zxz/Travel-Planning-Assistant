import type { StayLocation, TripStay } from './trips.js';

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
  blocked: { start: number; end: number; label: string; activityId?: string }[];
  origin: TripStay | null;
  firstTransferMinutes: number | null;
  conflicts: string[];
  warnings: string[];
}
export interface TripLogistics {
  tickets: TransportTicket[];
  days: LogisticsDay[];
  /** 返回住宿定位，方便地图路线使用；文字住宿不生成坐标。 */
  origins?: Record<string, StayLocation>;
}
