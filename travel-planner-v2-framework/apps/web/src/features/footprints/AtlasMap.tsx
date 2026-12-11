import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FootprintMapLocation } from '@travel/shared';
import {
  ATLAS_HEIGHT,
  ATLAS_PAD_X,
  ATLAS_PAD_Y,
  ATLAS_WIDTH,
  atlasShade,
  buildProjection,
  buildProjectionFromBounds,
  buildProjectionWithBox,
  countByFeature,
  featureAt,
  featureLabelGeometry,
  isNineDashFeature,
  pinScaleForZoom,
  type AtlasGeo,
  type AtlasFeature,
} from './atlas-geo';
import { loadAtlasRegions } from './region-loader';
import southChinaSea from './south-china-sea.json';
import './atlas-map.css';

/** 全国视图的 adcode。 */
export const NATIONAL_ADCODE = '100000';

const PIN_PATH = 'M0 0 C-6 -9 -13 -15 -13 -23 A13 13 0 1 1 13 -23 C13 -15 6 -9 0 0Z';
const VIEW_W = 1000;
const VIEW_H = 620;
const MIN_SCALE = 1;
const MAX_SCALE = 128;
const INSET_WIDTH = 150;
const INSET_HEIGHT = 190;
const INSET_PAD = 8;
/** 全国主图固定范围：大陆 + 台湾 + 海南岛；南海诸岛单独画附图。 */
const NATIONAL_BOUNDS = {
  minLongitude: 72,
  maxLongitude: 136,
  minLatitude: 17,
  maxLatitude: 54.5,
};

export interface AtlasMapProps {
  /** `100000` 显示全国省级行政区；传省级 adcode 显示该省下级行政区。 */
  adcode: string;
  locations: FootprintMapLocation[];
  /** 传了才可点击行政区（全国视图用来下钻）。 */
  onSelectRegion?: (adcode: string, name: string, feature: AtlasFeature) => void;
  /** 点击足迹点位时回调。 */
  onSelectLocation?: (location: FootprintMapLocation) => void;
  /** 行政区名称标签数量多时会挤，省级视图可以关掉。 */
  showLabels?: boolean;
}

/**
 * 行政区足迹地图（DataV GeoJSON 自绘，**不需要高德 Key**）。
 *
 * 与 D 的 `FootprintMap` 的分工：
 * - 本组件只负责「把行政区画出来 + 按坐标着色 + 画点位」，不依赖任何地图 SDK；
 * - `FootprintMap` 用高德底图，需要 `VITE_AMAP_WEB_KEY`，配好 Key 后可以并存。
 *
 * 着色依据是**前端按坐标落在哪个省/市多边形里**统计出来的，不依赖服务端
 * 逆地理编码，所以没有 Key 时也能点亮行政区。
 */
export default function AtlasMap({
  adcode,
  locations,
  onSelectRegion,
  onSelectLocation,
  showLabels = true,
}: AtlasMapProps) {
  const [geo, setGeo] = useState<AtlasGeo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);
  const [view, setView] = useState({ x: 0, y: 0, scale: 1 });
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{ x: number; y: number; captured: boolean } | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    loadAtlasRegions(adcode)
      .then((result) => {
        if (active) setGeo(result);
      })
      .catch((failure: unknown) => {
        if (active) {
          setError(failure instanceof Error ? failure.message : '行政区地图加载失败');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [adcode, retryToken]);

  const mainFeatures = useMemo(
    () => (geo ? geo.features.filter((feature) => !isNineDashFeature(feature)) : []),
    [geo],
  );
  const projection = useMemo(
    () =>
      geo
        ? adcode === NATIONAL_ADCODE
          ? buildProjectionFromBounds(
              mainFeatures,
              NATIONAL_BOUNDS,
              ATLAS_WIDTH,
              ATLAS_HEIGHT,
              ATLAS_PAD_X,
              ATLAS_PAD_Y,
            )
          : buildProjection(mainFeatures)
        : null,
    [adcode, geo, mainFeatures],
  );
  // 省级视图不能依赖服务端按 provinceAdcode 过滤：没有高德 Key 时足迹的 adcode 是 null，
  // 服务端会返回空。这里改用「点是否落在当前地图的行政区多边形里」来筛，纯前端。
  const visibleLocations = useMemo(() => {
    if (!geo) return [] as FootprintMapLocation[];
    if (adcode === NATIONAL_ADCODE) return locations;
    return locations.filter(
      (location) => featureAt(mainFeatures, location.longitude, location.latitude) !== null,
    );
  }, [geo, adcode, locations, mainFeatures]);

  const counts = useMemo(
    () => (geo ? countByFeature(mainFeatures, visibleLocations) : new Map<string, number>()),
    [geo, visibleLocations, mainFeatures],
  );

  const world = adcode === 'world';
  const [pixelScale, setPixelScale] = useState(0.48);
  const candidates = useMemo(() => {
    if (!geo || !projection || !showLabels) return [];
    return mainFeatures
      .flatMap((feature) => {
        const code = String(feature.properties.adcode);
        const name = feature.properties.name;
        if (!name || (!world && !feature.properties.centroid && !feature.properties.center)) {
          return [];
        }
        const { area, point } = featureLabelGeometry(feature, projection);
        return point
          ? [{ code, name, text: world && code === 'CHN' ? '中国' : name, point, area, feature }]
          : [];
      })
      .sort((a, b) => b.area - a.area);
  }, [geo, mainFeatures, projection, showLabels, world]);
  const unitsPerPixel = 1 / (view.scale * pixelScale);
  const font = Math.min(16, (world ? 10 : 11) + Math.log2(view.scale)) * unitsPerPixel;
  // 足迹钉随缩放非线性变大：既不会在全国视图挤成一团，放大后也不会还是小小的。
  const pinGrowth = pinScaleForZoom(view.scale);
  const labels = useMemo(() => {
    const occupied = visibleLocations.map((location) => {
      const [x, y] = projection!.position([location.longitude, location.latitude]);
      const width =
        Math.max(14, (location.placeName ?? location.cityName ?? '足迹').length * 6) / view.scale;
      return { x, y: y - 8 / view.scale, w: width, h: 30 / view.scale };
    });
    return candidates.filter((label) => {
      const [x, y] = label.point;
      const w = ((label.text.length + 0.5) * font) / 2,
        h = font * (world ? 0.57 : 0.72);
      if (
        label.area < (world ? 1.5 : 4) * w * h ||
        occupied.some((box) => Math.abs(x - box.x) < w + box.w && Math.abs(y - box.y) < h + box.h)
      )
        return false;
      occupied.push({ x, y, w, h });
      return true;
    });
  }, [candidates, font, projection, view.scale, visibleLocations, world]);
  const retry = useCallback(() => setRetryToken((value) => value + 1), []);

  const zoomBy = useCallback((factor: number, cx = 0.5, cy = 0.5) => {
    setView((current) => {
      const nextScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, current.scale * factor));
      if (nextScale === current.scale) return current;
      const worldW = VIEW_W / current.scale;
      const worldH = VIEW_H / current.scale;
      const nextW = VIEW_W / nextScale;
      const nextH = VIEW_H / nextScale;
      const px = current.x + cx * worldW;
      const py = current.y + cy * worldH;
      return { x: px - cx * nextW, y: py - cy * nextH, scale: nextScale };
    });
  }, []);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const measure = () => {
      const r = svg.getBoundingClientRect();
      if (r.width && r.height) setPixelScale(Math.min(r.width / VIEW_W, r.height / VIEW_H));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(svg);
    function zoomAt(factor: number, x: number, y: number) {
      const matrix = svg!.getScreenCTM();
      if (!matrix) return;
      const point = new DOMPoint(x, y).matrixTransform(matrix.inverse());
      const box = svg!.viewBox.baseVal;
      zoomBy(factor, (point.x - box.x) / box.width, (point.y - box.y) / box.height);
    }
    let distance = 0;
    const pinch = (event: TouchEvent) => {
      if (event.touches.length !== 2) {
        distance = 0;
        return;
      }
      event.preventDefault();
      dragRef.current = null;
      const [a, b] = Array.from(event.touches);
      const next = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      if (distance && next)
        zoomAt(next / distance, (a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2);
      distance = next;
    };
    const gestures = ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const;
    gestures.forEach((type) => svg.addEventListener(type, pinch, { passive: false }));
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      zoomAt(event.deltaY < 0 ? 1.3 : 0.77, event.clientX, event.clientY);
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      observer.disconnect();
      gestures.forEach((type) => svg.removeEventListener(type, pinch));
      svg.removeEventListener('wheel', onWheel);
    };
  }, [zoomBy, geo, loading]);

  function onPointerDown(event: React.PointerEvent<SVGSVGElement>) {
    if (view.scale <= MIN_SCALE) return;
    dragRef.current = { x: event.clientX, y: event.clientY, captured: false };
  }

  function onPointerMove(event: React.PointerEvent<SVGSVGElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const moveX = event.clientX - drag.x;
    const moveY = event.clientY - drag.y;
    if (!drag.captured) {
      if (Math.abs(moveX) < 3 && Math.abs(moveY) < 3) return;
      drag.captured = true;
      event.currentTarget.setPointerCapture?.(event.pointerId);
    }
    const dx = moveX * unitsPerPixel;
    const dy = moveY * unitsPerPixel;
    dragRef.current = { x: event.clientX, y: event.clientY, captured: true };
    setView((v) => ({ ...v, x: v.x - dx, y: v.y - dy }));
  }

  function onPointerEnd() {
    dragRef.current = null;
  }

  if (loading) {
    return (
      <section className="atlas-panel" aria-busy="true">
        <p className="atlas-empty" role="status">
          正在加载行政区地图…
        </p>
      </section>
    );
  }

  if (error || !geo || !projection) {
    return (
      <section className="atlas-panel">
        <p className="atlas-empty" role="alert">
          {error ?? '行政区地图不可用'}
          <button type="button" onClick={retry}>
            重试
          </button>
        </p>
      </section>
    );
  }

  return (
    <section className="atlas-panel">
      <svg
        ref={svgRef}
        className="atlas-svg"
        viewBox={`${view.x} ${view.y} ${VIEW_W / view.scale} ${VIEW_H / view.scale}`}
        preserveAspectRatio="xMidYMid meet"
        tabIndex={0}
        onKeyDown={(e) => {
          if (['+', '=', '-'].includes(e.key)) {
            e.preventDefault();
            zoomBy(e.key === '-' ? 0.5 : 2);
          }
        }}
        role="group"
        aria-label={
          adcode === NATIONAL_ADCODE
            ? '全国足迹分布图'
            : adcode === 'world'
              ? '世界足迹分布图'
              : '省级足迹分布图'
        }
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerLeave={onPointerEnd}
      >
        {mainFeatures.map((feature) => {
          const code = String(feature.properties.adcode);
          const name = feature.properties.name;
          const count = counts.get(code) ?? 0;
          const select = onSelectRegion ? () => onSelectRegion(code, name, feature) : undefined;
          return (
            <g key={code}>
              <path
                d={projection.path(feature)}
                fillRule="evenodd"
                style={{ fill: atlasShade(count) }}
                className={`atlas-region${count > 0 ? ' visited' : ''}`}
                role={select ? 'button' : undefined}
                tabIndex={select ? 0 : undefined}
                aria-label={name}
                onClick={select}
                onKeyDown={
                  select
                    ? (event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          select();
                        }
                      }
                    : undefined
                }
              >
                <title>{count > 0 ? `${name} · ${count} 个足迹` : name}</title>
              </path>
            </g>
          );
        })}

        {labels.map(({ code, name, text, point: [x, y], feature }) => {
          const select = onSelectRegion ? () => onSelectRegion(code, name, feature) : undefined;
          return (
            <text
              key={code}
              className="atlas-label"
              aria-label={select ? name : undefined}
              x={x}
              y={y}
              dominantBaseline="central"
              role={select ? 'button' : undefined}
              tabIndex={select ? 0 : undefined}
              onClick={select}
              style={{
                fontSize: font,
                pointerEvents: select ? 'auto' : 'none',
                cursor: select ? 'pointer' : undefined,
              }}
              onKeyDown={
                select
                  ? (event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        select();
                      }
                    }
                  : undefined
              }
            >
              {text}
            </text>
          );
        })}
        {visibleLocations.map((location) => {
          const [x, y] = projection.position([location.longitude, location.latitude]);
          return (
            <g
              key={location.locationId}
              className="atlas-pin"
              transform={`translate(${x},${y}) scale(${pinGrowth / view.scale})`}
              aria-label={location.placeName ?? location.cityName ?? '足迹'}
              role={onSelectLocation ? 'button' : undefined}
              tabIndex={onSelectLocation ? 0 : undefined}
              style={onSelectLocation ? { cursor: 'pointer' } : undefined}
              onKeyDown={(event) => {
                if (['Enter', ' '].includes(event.key)) {
                  event.preventDefault();
                  onSelectLocation?.(location);
                }
              }}
              onClick={onSelectLocation ? () => onSelectLocation(location) : undefined}
            >
              <path d={PIN_PATH} />
              <circle cy="-23" r="4" />
              <text y="18">{location.placeName ?? location.cityName ?? '足迹'}</text>
            </g>
          );
        })}
      </svg>
      {adcode === NATIONAL_ADCODE && <SouthChinaSeaInset />}
    </section>
  );
}

/**
 * 全国视图右下角的南海诸岛附图。
 *
 * DataV 的全国数据把九段线单独放在 `100000_JD` 要素里，如果直接参与主图包围盒，
 * 会把全国地图压得很小且九段线在海面上不显眼。这里把九段线和三沙市岛礁单独画进
 * 一个固定附图，既符合地图习惯，也让主图更大。
 */
function SouthChinaSeaInset() {
  const [open, setOpen] = useState(true);
  const preview = useRef<HTMLDialogElement>(null);
  if (!open) {
    return (
      <button type="button" className="atlas-inset-toggle" onClick={() => setOpen(true)}>
        南海诸岛
      </button>
    );
  }
  return (
    <div className="atlas-inset">
      <button
        type="button"
        className="atlas-inset-preview"
        aria-label="放大南海诸岛附图"
        aria-haspopup="dialog"
        onClick={() => preview.current?.showModal()}
      >
        <SouthChinaSeaMap />
        <span className="atlas-inset-caption">
          南海诸岛
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <circle cx="10" cy="10" r="6" />
            <path d="m14.5 14.5 5 5M8 10h4m-2-2v4" />
          </svg>
        </span>
      </button>
      <button
        type="button"
        className="atlas-inset-close"
        aria-label="隐藏南海诸岛附图"
        title="隐藏南海诸岛附图"
        onClick={() => setOpen(false)}
      >
        <InsetCloseIcon />
      </button>
      <dialog
        ref={preview}
        className="atlas-inset-dialog"
        aria-label="南海诸岛放大图"
        onClick={(event) => {
          if (event.target === event.currentTarget) preview.current?.close();
        }}
      >
        <div className="atlas-inset-dialog-content">
          <header>
            <h2>南海诸岛</h2>
            <button
              type="button"
              className="atlas-inset-close"
              aria-label="关闭南海诸岛放大图"
              onClick={() => preview.current?.close()}
            >
              <InsetCloseIcon />
            </button>
          </header>
          <SouthChinaSeaMap />
        </div>
      </dialog>
    </div>
  );
}

const seaFeatures = southChinaSea.features as AtlasFeature[];
const seaProjection = buildProjectionWithBox(
  seaFeatures,
  INSET_WIDTH - INSET_PAD * 2,
  INSET_HEIGHT - INSET_PAD * 2,
  INSET_PAD,
  INSET_PAD,
);

function SouthChinaSeaMap() {
  return (
    <svg
      className="atlas-inset-map"
      viewBox={`0 0 ${INSET_WIDTH} ${INSET_HEIGHT}`}
      role="img"
      aria-label="南海诸岛"
    >
      {seaFeatures.map((feature) => (
        <path
          key={String(feature.properties.adcode)}
          d={seaProjection.path(feature)}
          className={isNineDashFeature(feature) ? 'atlas-inset-dash' : 'atlas-inset-island'}
        />
      ))}
    </svg>
  );
}

function InsetCloseIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="m4 4 8 8m0-8-8 8" />
    </svg>
  );
}
