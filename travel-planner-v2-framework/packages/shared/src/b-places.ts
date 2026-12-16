export type Theme = 'history' | 'nature' | 'landmark' | 'art' | 'family' | 'local';
export type TransportMode = 'walking' | 'driving' | 'transit';
export type RouteMode = TransportMode | 'cycling';
export interface Coordinates {
  longitude: number;
  latitude: number;
  coordinateSystem: 'GCJ-02';
}
export interface Destination {
  id: string;
  name: string;
  level: 'province' | 'city';
  parentId: string | null;
  adcode: string;
  timeZone: string;
}
export interface Place {
  id: string;
  cityId: string;
  name: string;
  categories: Theme[];
  address: string;
  coordinates: Coordinates;
  suggestedDurationMinutes: number;
  description: string;
  openingHoursText: string | null;
  source: 'fixture' | 'curated' | 'provider';
  updatedAt: string;
}
export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}
export interface ApiError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}
export interface TravelWarning {
  code: string;
  message: string;
  placeIds?: string[];
}
export interface RouteStep {
  instruction: string;
  road: string;
  distanceMeters?: number;
  durationMinutes?: number;
}
export interface RoutePreview {
  /** 高德实际查询完成时间及缓存截止时间，复用缓存不刷新这两个时间。 */
  verifiedAt?: string;
  validUntil?: string;
  durationMinutes: number;
  source: 'provider' | 'estimate';
  warnings: TravelWarning[];
  /** 路线总距离（米）；高德返回字段，缺省时不展示。 */
  distanceMeters?: number;
  paths?: [number, number][][];
  /** 步行/自驾的逐段指引。 */
  steps?: RouteStep[];
  /** 公交/地铁的换乘分段。 */
  transitSteps?: TransitStep[];
}
export interface TransitStep {
  mode: 'walking' | 'bus' | 'railway' | 'taxi';
  name: string;
  departureStop?: string;
  arrivalStop?: string;
  entrance?: string;
  exit?: string;
  serviceNotice?: string;
  stopCount?: number;
  distanceMeters?: number;
  durationMinutes?: number;
}
export interface ReverseLocation {
  placeName: string;
  cityId: string | null;
  cityAdcode: string | null;
  warnings: TravelWarning[];
}
