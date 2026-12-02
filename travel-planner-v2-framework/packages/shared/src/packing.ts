import type { TripPackingItem } from './trips.js';

export interface PackingSuggestion {
  id: string;
  label: string;
  group: 'basics' | 'itinerary' | 'stay' | 'season' | 'weather';
  reasons: string[];
}
export interface PackingWeatherDay {
  date: string;
  dayWeather: string;
  nightWeather: string;
  low: number;
  high: number;
}
export interface PackingWeather {
  status: 'available' | 'out_of_range' | 'unavailable' | 'not_configured';
  source: 'amap' | null;
  checkedAt: string | null;
  reportTime: string | null;
  days: PackingWeatherDay[];
  message: string;
}
export interface PackingSuggestions {
  items: PackingSuggestion[];
  weather: PackingWeather;
  generatedAt: string;
  method: 'rules';
}
export interface PackingList {
  items: TripPackingItem[];
  reminder: PackingReminder;
}
export interface PackingReminder {
  enabled: boolean;
  remindAt: string | null;
}
export interface AddPackingItems {
  suggestionIds?: string[];
  label?: string;
}
