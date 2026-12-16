/**
 * 行政区地图的纯几何工具：给 `AtlasMap` 用，也是唯一能单测的部分。
 *
 * 数据来源：阿里 DataV.GeoAtlas 的行政区 GeoJSON（`areas_v3/bound/{adcode}_full.json`）。
 * 用它自绘地图的好处是**不需要高德 Key**：省份归属由坐标落在哪个多边形里算出来，
 * 不依赖服务端逆地理编码。
 *
 * 坐标约定：GeoJSON 是 [经度, 纬度]；投影沿用 V1 的 Web 墨卡托变体，y 轴取负以便 SVG 向下。
 */

export interface AtlasProperties {
  adcode: number | string;
  name: string;
  center?: number[];
  centroid?: number[];
  level?: string;
}

export interface AtlasFeature {
  properties: AtlasProperties;
  geometry: {
    type: 'Polygon' | 'MultiPolygon' | string;
    coordinates: number[][][] | number[][][][];
  };
}

export interface AtlasGeo {
  features: AtlasFeature[];
}

/** 绘图区尺寸与留白，与 V1 的 `viewBox 0 0 1000 620` 对齐。 */
export const ATLAS_WIDTH = 940;
export const ATLAS_HEIGHT = 570;
export const ATLAS_PAD_X = 30;
export const ATLAS_PAD_Y = 25;

/** DataV 全国数据里九段线要素的 adcode；它不参与主图投影，改画在右下角附图。 */
export const NINE_DASH_ADCODE = '100000_JD';

export function isNineDashFeature(feature: AtlasFeature): boolean {
  return String(feature.properties.adcode) === NINE_DASH_ADCODE;
}

/** 足迹钉相对屏幕尺寸的放大倍数：缩放到 2× 约 1.16×，封顶 2.2×。 */
export function pinScaleForZoom(scale: number): number {
  return Math.min(2.2, Math.max(1, Math.pow(Math.max(1, scale), 0.22)));
}

/** 5 档色阶：0 / 1–2 / 3–5 / 6–9 / 10+；色值跟随页面主题。 */
export const ATLAS_SHADES = [
  'var(--atlas-shade-0)',
  'var(--atlas-shade-1)',
  'var(--atlas-shade-2)',
  'var(--atlas-shade-3)',
  'var(--atlas-shade-4)',
];

export function atlasShade(count: number): string {
  const index = count <= 0 ? 0 : count < 3 ? 1 : count < 6 ? 2 : count < 10 ? 3 : 4;
  return ATLAS_SHADES[index]!;
}

const RAD = Math.PI / 180;

/** 经纬度 → 投影坐标（y 轴向下为正）。 */
export function projectCoordinate(point: number[]): [number, number] {
  const longitude = point[0] ?? 0;
  const latitude = point[1] ?? 0;
  return [longitude, -Math.log(Math.tan(Math.PI / 4 + (latitude * RAD) / 2)) / RAD];
}

/** 取多边形的分组：每个 Polygon 是 [外环, 洞...]。 */
export function featurePolygons(feature: AtlasFeature): number[][][][] {
  if (feature.geometry.type === 'Polygon') {
    return [feature.geometry.coordinates as number[][][]];
  }
  return feature.geometry.coordinates as number[][][][];
}

/** 取所有环（外环与洞混在一起，仅用于算包围盒与画路径）。 */
export function featureRings(feature: AtlasFeature): number[][][] {
  return featurePolygons(feature).flat();
}

/** 射线法：点是否在单个环内。 */
export function pointInRing(longitude: number, latitude: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i]?.[0];
    const yi = ring[i]?.[1];
    const xj = ring[j]?.[0];
    const yj = ring[j]?.[1];
    if (xi === undefined || yi === undefined || xj === undefined || yj === undefined) continue;
    if (yi > latitude === yj > latitude) continue;
    const crossLng = ((xj - xi) * (latitude - yi)) / (yj - yi) + xi;
    if (longitude < crossLng) inside = !inside;
  }
  return inside;
}

/** 点是否落在该要素内（在外环内且不在任何一个洞里）。 */
export function featureContains(
  feature: AtlasFeature,
  longitude: number,
  latitude: number,
): boolean {
  for (const polygon of featurePolygons(feature)) {
    const [outer, ...holes] = polygon;
    if (!outer || !pointInRing(longitude, latitude, outer)) continue;
    if (holes.some((hole) => pointInRing(longitude, latitude, hole))) continue;
    return true;
  }
  return false;
}

/** 找出包含该坐标的要素；没有则返回 null（例如落在海上）。 */
export function featureAt(
  features: AtlasFeature[],
  longitude: number,
  latitude: number,
): AtlasFeature | null {
  for (const feature of features) {
    if (featureContains(feature, longitude, latitude)) return feature;
  }
  return null;
}

/** 按要素统计点位数量：adcode → count。落在任何要素外的点直接跳过。 */
export function countByFeature(
  features: AtlasFeature[],
  points: { longitude: number; latitude: number }[],
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const point of points) {
    const feature = featureAt(features, point.longitude, point.latitude);
    if (!feature) continue;
    const code = String(feature.properties.adcode);
    counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  return counts;
}

export interface AtlasProjection {
  /** 经纬度 → SVG 坐标。 */
  position(point: number[]): [number, number];
  /** 要素 → SVG 路径字符串。 */
  path(feature: AtlasFeature): string;
}

/** 缺少标注坐标时，在投影后的最大陆块内选取标签位置。 */
export function featureLabelGeometry(feature: AtlasFeature, projection: AtlasProjection) {
  let mainPolygon: [number, number][][] = [];
  let mainArea = 0;
  let area = 0;
  for (const polygon of featurePolygons(feature)) {
    const projected = polygon.map((ring) => ring.map(projection.position));
    const [outer] = projected;
    if (!outer || outer.length < 3) continue;
    const polygonArea =
      Math.abs(
        outer.reduce((sum, [x, y], index) => {
          const [nextX, nextY] = outer[(index + 1) % outer.length]!;
          return sum + x * nextY - y * nextX;
        }, 0),
      ) / 2;
    area += polygonArea;
    if (polygonArea > mainArea) {
      mainArea = polygonArea;
      mainPolygon = projected;
    }
  }
  const anchor = feature.properties.centroid ?? feature.properties.center;
  if (anchor) return { area, point: projection.position(anchor) };
  const outer = mainPolygon[0];
  if (!outer) return { area, point: null };
  const rows = outer.map(([, y]) => y);
  const top = Math.min(...rows);
  const bottom = Math.max(...rows);
  let point: [number, number] | null = null;
  let widest = 0;
  for (const fraction of [0.5, 0.35, 0.65, 0.2, 0.8]) {
    const y = top + (bottom - top) * fraction;
    const intersections = [];
    for (const ring of mainPolygon) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [x1, y1] = ring[j]!;
        const [x2, y2] = ring[i]!;
        if (y1 > y === y2 > y) continue;
        intersections.push(x1 + ((y - y1) * (x2 - x1)) / (y2 - y1));
      }
    }
    intersections.sort((a, b) => a - b);
    for (let i = 0; i + 1 < intersections.length; i += 2) {
      const left = intersections[i]!;
      const right = intersections[i + 1]!;
      if (right - left <= widest) continue;
      widest = right - left;
      point = [(left + right) / 2, y];
    }
  }
  return { area, point };
}

/**
 * 按所有要素的包围盒做等比缩放，映射到指定绘图区。
 * 没有点时返回恒等映射，避免出现 NaN 路径。
 */
export function buildProjectionWithBox(
  features: AtlasFeature[],
  width: number,
  height: number,
  padX: number,
  padY: number,
): AtlasProjection {
  // 注意层级：featureRings 返回的是「环的数组」，projectCoordinate 只接受「点」。
  // 早期写成 featureRings(feature).map(projectCoordinate) 会把整个环当成点，
  // point[0] / point[1] 变成数组，包围盒直接算出 NaN。
  const projected = features.flatMap((feature) =>
    featureRings(feature).flatMap((ring) => ring.map(projectCoordinate)),
  );
  if (projected.length === 0) {
    return {
      position: () => [padX, padY],
      path: () => '',
    };
  }
  const xs = projected.map(([x]) => x);
  const ys = projected.map(([, y]) => y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const scale = Math.min(width / (maxX - minX || 1), height / (maxY - minY || 1));

  const position = (point: number[]): [number, number] => {
    const [x, y] = projectCoordinate(point);
    return [padX + (x - minX) * scale, padY + (y - minY) * scale];
  };

  const path = (feature: AtlasFeature): string =>
    featureRings(feature)
      .map(
        (ring) =>
          ring.map((point, index) => `${index ? 'L' : 'M'}${position(point).join(',')}`).join(' ') +
          'Z',
      )
      .join(' ');

  return { position, path };
}

/** 主图投影：全国/省级视图共用同一绘图区。 */
export function buildProjection(features: AtlasFeature[]): AtlasProjection {
  return buildProjectionWithBox(features, ATLAS_WIDTH, ATLAS_HEIGHT, ATLAS_PAD_X, ATLAS_PAD_Y);
}

export interface GeoBounds {
  minLongitude: number;
  minLatitude: number;
  maxLongitude: number;
  maxLatitude: number;
}

/**
 * 用固定经纬度范围做投影。
 *
 * 全国主图不能直接按要素包围盒算：海南省要素包含南海岛礁，最南到北纬 3.8°，
 * 会把大陆压得很小。这里固定到「大陆 + 台湾 + 海南岛」的范围，南海诸岛由附图展示。
 */
export function buildProjectionFromBounds(
  features: AtlasFeature[],
  bounds: GeoBounds,
  width: number,
  height: number,
  padX: number,
  padY: number,
): AtlasProjection {
  const minX = bounds.minLongitude;
  const maxX = bounds.maxLongitude;
  const minY = projectCoordinate([0, bounds.maxLatitude])[1];
  const maxY = projectCoordinate([0, bounds.minLatitude])[1];
  const scale = Math.min(width / (maxX - minX || 1), height / (maxY - minY || 1));
  const position = (point: number[]): [number, number] => {
    const [x, y] = projectCoordinate(point);
    return [padX + (x - minX) * scale, padY + (y - minY) * scale];
  };
  const path = (feature: AtlasFeature): string =>
    featureRings(feature)
      .map(
        (ring) =>
          ring.map((point, index) => `${index ? 'L' : 'M'}${position(point).join(',')}`).join(' ') +
          'Z',
      )
      .join(' ');
  return { position, path };
}
