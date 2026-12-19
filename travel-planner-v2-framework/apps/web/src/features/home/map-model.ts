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

export interface KindCounts {
  景点: number;
  美食: number;
  住宿: number;
  车站: number;
}

export interface PlaceMarkerView {
  type: 'poi';
  key: string;
  id: string;
  name: string;
  kind: Kind;
  longitude: number;
  latitude: number;
  x: number;
  y: number;
  size: number;
  selected: boolean;
}

export interface ClusterMarkerView {
  type: 'cluster';
  key: string;
  longitude: number;
  latitude: number;
  x: number;
  y: number;
  count: number;
  counts: KindCounts;
  size: number;
  memberIds: string[];
}

export type MapMarkerView = PlaceMarkerView | ClusterMarkerView;

export const MARKER_VIEW_PADDING_PX = 64;
export const SEARCH_CENTER_THRESHOLD_METERS = 200;

/**
 * 缩小地图时图标分档变小；聚合是否发生由屏幕中心距决定，不写死 zoom。
 */
export function markerSizeForZoom(zoom: number) {
  if (zoom >= 15) return 32;
  if (zoom >= 13) return 26;
  return 22;
}

export function clusterRadiusForZoom(zoom: number) {
  return markerSizeForZoom(zoom) * 0.9;
}

export function clusterSizeForCount(count: number) {
  if (count >= 10) return 46;
  if (count >= 5) return 40;
  return 34;
}

function emptyCounts(): KindCounts {
  return { 景点: 0, 美食: 0, 住宿: 0, 车站: 0 };
}

function insideViewport(place: ProjectedPlace, width: number, height: number, padding: number) {
  return (
    place.x >= -padding &&
    place.x <= width + padding &&
    place.y >= -padding &&
    place.y <= height + padding
  );
}

/**
 * 把屏幕坐标上的点聚类：所有类别合并成多色簇，选中点永远不参与聚合。
 * 当前首页地图最多 75 个点，O(n²) 的同屏距离比较足够了。
 */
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
): MapMarkerView[] {
  const markerSize = markerSizeForZoom(zoom);
  const clusterRadius = clusterRadiusForZoom(zoom);
  const visible = places.filter(
    (place) => place.id === selectedId || insideViewport(place, width, height, padding),
  );
  const selected = visible.find((place) => place.id === selectedId);
  const clusterable = visible.filter((place) => place.id !== selectedId);

  const parent = clusterable.map((_, index) => index);
  const find = (index: number): number => {
    let root = index;
    while (parent[root] !== root) root = parent[root];
    while (parent[index] !== index) {
      const next = parent[index];
      parent[index] = root;
      index = next;
    }
    return root;
  };
  const union = (left: number, right: number) => {
    const leftRoot = find(left);
    const rightRoot = find(right);
    if (leftRoot !== rightRoot) parent[rightRoot] = leftRoot;
  };

  for (let left = 0; left < clusterable.length; left += 1) {
    for (let right = left + 1; right < clusterable.length; right += 1) {
      if (
        Math.hypot(
          clusterable[left].x - clusterable[right].x,
          clusterable[left].y - clusterable[right].y,
        ) <= clusterRadius
      ) {
        union(left, right);
      }
    }
  }

  const groups = new Map<number, ProjectedPlace[]>();
  clusterable.forEach((place, index) => {
    const root = find(index);
    const group = groups.get(root);
    if (group) group.push(place);
    else groups.set(root, [place]);
  });

  const views: MapMarkerView[] = [];
  for (const group of groups.values()) {
    if (group.length === 1) {
      const place = group[0];
      views.push({
        type: 'poi',
        key: `poi:${place.id}`,
        ...place,
        size: markerSize,
        selected: false,
      });
      continue;
    }
    const counts = emptyCounts();
    for (const place of group) counts[place.kind] += 1;
    const memberIds = group.map((place) => place.id).sort();
    const average = (values: number[]) =>
      values.reduce((total, value) => total + value, 0) / values.length;
    views.push({
      type: 'cluster',
      key: `cluster:${memberIds.join(',')}`,
      longitude: average(group.map((place) => place.longitude)),
      latitude: average(group.map((place) => place.latitude)),
      x: average(group.map((place) => place.x)),
      y: average(group.map((place) => place.y)),
      count: group.length,
      counts,
      size: clusterSizeForCount(group.length),
      memberIds,
    });
  }

  if (selected) {
    views.push({
      type: 'poi',
      key: `poi:${selected.id}`,
      ...selected,
      size: markerSize,
      selected: true,
    });
  }

  return views.sort((left, right) => left.key.localeCompare(right.key));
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
