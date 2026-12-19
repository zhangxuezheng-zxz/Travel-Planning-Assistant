import type { Kind, Point } from './nearby';

export interface ProjectedPlace {
  id: string;
  name: string;
  kind: Kind;
  longitude: number;
  latitude: number;
  x: number;
  y: number;
}

export interface PlaceMarkerView extends ProjectedPlace {
  key: string;
  size: number;
  selected: boolean;
}

export const MARKER_VIEW_PADDING_PX = 64;
export const SEARCH_CENTER_THRESHOLD_METERS = 200;

export function markerSizeForZoom(zoom: number) {
  return zoom >= 16 ? 22 : zoom >= 13 ? 20 : 18;
}

function spacingForZoom(zoom: number) {
  return Math.max(30, Math.min(88, 48 * 2 ** ((15 - zoom) / 5)));
}

function insideViewport(place: ProjectedPlace, width: number, height: number, padding: number) {
  return (
    place.x >= -padding &&
    place.x <= width + padding &&
    place.y >= -padding &&
    place.y <= height + padding
  );
}

// 选中点优先，随后按推荐列表的距离顺序保留真实地点，屏幕网格只用于快速避让。
export function buildMapMarkers(
  places: ProjectedPlace[],
  {
    zoom,
    width,
    height,
    selectedId,
    padding = MARKER_VIEW_PADDING_PX,
  }: {
    zoom: number;
    width: number;
    height: number;
    selectedId: string | null;
    padding?: number;
  },
): PlaceMarkerView[] {
  const size = markerSizeForZoom(zoom);
  const spacing = spacingForZoom(zoom);
  const cells = new Map<string, ProjectedPlace[]>();
  const markers: PlaceMarkerView[] = [];
  function show(point: ProjectedPlace) {
    const x = Math.floor(point.x / spacing),
      y = Math.floor(point.y / spacing);
    for (let i = x - 1; i <= x + 1; i++) {
      for (let j = y - 1; j <= y + 1; j++) {
        const cell = cells.get(`${i}:${j}`);
        if (
          cell?.some((other) => (point.x - other.x) ** 2 + (point.y - other.y) ** 2 < spacing ** 2)
        )
          return;
      }
    }
    const key = `${x}:${y}`;
    const cell = cells.get(key) ?? [];
    cell.push(point);
    cells.set(key, cell);
    markers.push({ ...point, key: 'poi:' + point.id, selected: point.id === selectedId, size });
  }
  const selected = places.find((p) => p.id === selectedId);
  if (selected) show(selected);
  // 缓冲区中的点不应挤掉屏幕内的地点。
  const buffer: ProjectedPlace[] = [];
  for (const p of places) {
    if (p.id === selectedId) continue;
    if (insideViewport(p, width, height, 0)) show(p);
    else if (insideViewport(p, width, height, padding)) buffer.push(p);
  }
  buffer.forEach(show);
  return markers;
}

/** GCJ-02 经度/纬度点的球面距离，用于判断是否值得重新搜索周边。 */
export function distanceMeters(left: Point, right: Point) {
  const earthRadius = 6_371_000;
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitudeDelta = toRadians(right.latitude - left.latitude);
  const longitudeDelta = toRadians(right.longitude - left.longitude);
  const latitude = toRadians(left.latitude);
  const otherLatitude = toRadians(right.latitude);
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(latitude) * Math.cos(otherLatitude) * Math.sin(longitudeDelta / 2) ** 2;
  return 2 * earthRadius * Math.asin(Math.sqrt(haversine));
}

export function shouldSearchAfterPan(
  previous: Point,
  next: Point,
  thresholdMeters = SEARCH_CENTER_THRESHOLD_METERS,
) {
  return distanceMeters(previous, next) >= thresholdMeters;
}

// 2D 地图，优先用 SDK 当前分辨率，首次加载时按墨卡托投影计算。
export function mapScale(zoom: number, latitude: number, resolution?: number) {
  const metersPerPixel =
    resolution && resolution > 0 && Number.isFinite(resolution)
      ? resolution
      : (40075016.686 * Math.cos((latitude * Math.PI) / 180)) / (256 * 2 ** zoom);
  const max = metersPerPixel * 94;
  const base = 10 ** Math.floor(Math.log10(max));
  const meters = base * (max >= 5 * base ? 5 : max >= 2 * base ? 2 : 1);
  return {
    width: Math.round(meters / metersPerPixel),
    label: meters >= 1000 ? `${meters / 1000} 公里` : `${meters} 米`,
  };
}
