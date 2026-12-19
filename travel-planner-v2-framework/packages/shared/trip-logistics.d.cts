import type { Trip, TripStay } from './src/trips.js' with { 'resolution-mode': 'import' };
import type { RecommendationPlace } from './src/recommendations.js' with {
  'resolution-mode': 'import',
};
import type { TransportTicket, TripLogistics, LogisticsDay } from './src/transport.js' with {
  'resolution-mode': 'import',
};
type Point = { longitude: number; latitude: number };
export function distance(a: unknown, b: unknown): number | null;
export function journeyMinutes(a: unknown, b: unknown, mode: string): number | null;
export function spatialGroups<T extends { id: string; coordinates?: Point | null }>(
  places: T[],
  days: number,
  count?: number,
): T[][];
export function departureStay(
  stays: TripStay[],
  date: string,
  firstDate: string | null,
): TripStay | null;
export function dayWindows(
  trip: Trip,
  tickets?: TransportTicket[],
  stays?: TripStay[],
): LogisticsDay[];
export function logisticsDetails(
  trip: Trip,
  places: RecommendationPlace[],
  tickets?: TransportTicket[],
  stays?: TripStay[],
): TripLogistics;
export function planWithLogistics(
  trip: Trip,
  places: RecommendationPlace[],
  tickets?: TransportTicket[],
  stays?: TripStay[],
): { days: Trip['days']; unassignedPlaceIds: string[] };
export function ticketReminders(
  tripId: string,
  tickets: TransportTicket[],
): {
  id: string;
  tripId: string;
  kind: 'transport-departure';
  due: string;
  title: string;
  detail: string;
}[];
import type { ReminderSettings } from './src/index.js' with {
  'resolution-mode': 'import',
};
export type ReminderTrip = {
  id: string;
  destination: string;
  startDate: string;
  endDate: string;
};

export type TripReminder = {
  id: string;
  title: string;
  due: string;
  detail: string;
  kind:
    | 'ticket-out'
    | 'ticket-back'
    | 'flight-ticket-out'
    | 'flight-ticket-back'
    | 'flight-checkin'
    | 'transport-departure';
  tripId: string;
};

export function shiftDate(date: string, days: number): string;
export function buildReminders(trip: ReminderTrip, settings: ReminderSettings): TripReminder[];
