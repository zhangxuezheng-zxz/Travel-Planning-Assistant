import type { ScheduleItem, Trip, TripActivity, TripStay } from './trips.js';

/** 名称、地址来自当前数据库目录；目录记录缺失时不虚构内容。 */
export interface TripChatPlace {
  id: string;
  name: string | null;
  address: string | null;
  available: boolean;
}

export interface TripChatContext {
  id: string;
  title: string;
  status: Trip['status'];
  revision: number;
  city: { id: string; name: string | null };
  timeZone: string;
  startDate: string | null;
  endDate: string | null;
  themes: Trip['planningInput']['themes'];
  pace: Trip['planningInput']['pace'];
  transportMode: Trip['planningInput']['transportMode'];
  selectedPlaces: TripChatPlace[];
  days: { date: string; items: (ScheduleItem & { place: TripChatPlace })[]; stays: TripStay[] }[];
  activities: TripActivity[];
  stays: TripStay[];
  updatedAt: string;
}

export interface TripChatContextPage {
  items: TripChatContext[];
  page: number;
  pageSize: number;
  total: number;
}
