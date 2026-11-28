export type Point = { longitude: number; latitude: number };
export const types = {
  景点: '110000',
  美食: '050000',
  住宿: '100000',
  车站: '150500|150700',
} as const;
export type Kind = keyof typeof types;
export interface NearbyPlace extends Point {
  id: string;
  name: string;
  kind: Kind;
  address: string;
  intro: string;
  distance: number;
}
export function distanceLabel(m: number) {
  return m < 1000 ? `${Math.round(m)}米` : `${(m / 1000).toFixed(1)}公里`;
}
