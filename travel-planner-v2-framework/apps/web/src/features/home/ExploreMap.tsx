import { useCallback, useEffect, useRef, useState } from 'react';
import { loadAmap } from '../footprints/map-adapter';
import {
  buildMapMarkers,
  mapScale,
  shouldSearchAfterPan,
  type PlaceMarkerView,
  type ProjectedPlace,
} from './map-model';
import type { Kind, NearbyPlace, Point } from './nearby';

const paths: Record<Kind, string> = {
  景点: 'M2 19l7-12 4 7 3-5 6 10H2z',
  美食: 'M4 3v6c0 4 6 4 6 0V3M7 3v18M19 3c-4 3-5 8-3 10h3m0-10v18',
  住宿: 'M3 5v15m18-7v7M3 16h18v-4a2 2 0 00-2-2h-7v6M5 10a2 2 0 104 0 2 2 0 10-4 0z',
  车站: 'M5 4h14v13H5zM5 11h14M7 18l-2 3m12-3 2 3',
};
const PANEL_PADDING_PX = 64;

export function HomeIcon({ kind }: { kind: Kind }) {
  return (
    <svg
      viewBox="0 0 24 24"
      data-kind={kind}
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.55"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d={paths[kind]} />
    </svg>
  );
}

type SDK = Awaited<ReturnType<typeof loadAmap>>;
type MapInstance = InstanceType<SDK['Map']>;
type MarkerInstance = InstanceType<SDK['Marker']>;

interface MarkerEntry {
  marker: MarkerInstance;
  element: HTMLButtonElement;
  view: PlaceMarkerView;
}

function pinSvg(kind: Kind) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[kind]}"/></svg>`;
}

function createPinElement(view: PlaceMarkerView) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'explore-pin';
  button.dataset.kind = view.kind;
  button.style.setProperty('--pin-size', `${view.size}px`);
  button.title = view.name;
  button.setAttribute('aria-label', view.name);
  button.setAttribute('aria-pressed', String(view.selected));
  button.innerHTML = pinSvg(view.kind);
  return button;
}

export default function ExploreMap({
  center,
  searchPoint,
  userLocation,
  items,
  selected,
  onSelect,
  onCenterChange,
}: {
  center: Point;
  searchPoint: Point;
  userLocation: Point | null;
  items: NearbyPlace[];
  selected: string | null;
  onSelect: (id: string) => void;
  onCenterChange?: (point: Point) => void;
}) {
  const initialCenter = useRef(center);
  const el = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState<{ sdk: SDK; map: MapInstance } | null>(null);
  const [failed, setFailed] = useState(false),
    [attempt, retry] = useState(0);
  const markers = useRef(new Map<string, MarkerEntry>());
  const frame = useRef<number | null>(null);
  const ruler = useRef<HTMLDivElement>(null);
  const itemsRef = useRef(items);
  const selectedRef = useRef(selected);
  const onSelectRef = useRef(onSelect);
  const onCenterChangeRef = useRef(onCenterChange);
  const searchPointRef = useRef(searchPoint);
  itemsRef.current = items;
  selectedRef.current = selected;
  onSelectRef.current = onSelect;
  onCenterChangeRef.current = onCenterChange;
  searchPointRef.current = searchPoint;

  useEffect(() => {
    let active = true;
    let map: MapInstance | undefined;
    loadAmap()
      .then((sdk) => {
        if (!active || !el.current) return;
        map = new sdk.Map(el.current, {
          zoom: 15,
          center: [initialCenter.current.longitude, initialCenter.current.latitude],
          viewMode: '2D',
          resizeEnable: true,
          scrollWheel: true,
          touchZoom: true,
        });
        setLive({ sdk, map });
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      if (frame.current !== null) {
        window.cancelAnimationFrame(frame.current);
        frame.current = null;
      }
      markers.current.clear();
      map?.destroy();
      setLive(null);
    };
  }, [attempt]);

  const renderMarkers = useCallback(() => {
    if (!live || !el.current) return;
    const width = el.current.clientWidth;
    const height = el.current.clientHeight;
    if (!width || !height) return;
    const zoom = live.map.getZoom();
    if (ruler.current) {
      const scale = mapScale(zoom, live.map.getCenter().getLat(), live.map.getResolution?.());
      const width = scale.width + 'px';
      if (ruler.current.style.width !== width) ruler.current.style.width = width;
      if (ruler.current.textContent !== scale.label) ruler.current.textContent = scale.label;
    }
    const points: ProjectedPlace[] = itemsRef.current.map((item) => {
      const pixel = live.map.lngLatToContainer([item.longitude, item.latitude]);
      return {
        id: item.id,
        name: item.name,
        kind: item.kind,
        longitude: item.longitude,
        latitude: item.latitude,
        x: pixel.getX(),
        y: pixel.getY(),
      };
    });
    const views = buildMapMarkers(points, {
      zoom,
      width,
      height,
      selectedId: selectedRef.current,
      padding: PANEL_PADDING_PX,
    });
    const desired = new Set(views.map((view) => view.key));
    for (const [key, entry] of markers.current) {
      if (desired.has(key)) continue;
      entry.marker.setMap(null);
      markers.current.delete(key);
    }
    for (const view of views) {
      const entry = markers.current.get(view.key);
      if (entry) {
        const old = entry.view;
        const samePosition = old.longitude === view.longitude && old.latitude === view.latitude;
        if (samePosition && old.kind === view.kind && old.name === view.name) {
          if (old.size !== view.size)
            entry.element.style.setProperty('--pin-size', `${view.size}px`);
          if (old.selected !== view.selected) {
            entry.element.setAttribute('aria-pressed', String(view.selected));
            entry.marker.setzIndex(view.selected ? 180 : 110);
          }
          entry.view = view;
          continue;
        }
        entry.marker.setMap(null);
        markers.current.delete(view.key);
      }
      const element = createPinElement(view);
      element.onclick = (event) => {
        event.stopPropagation();
        onSelectRef.current(view.id);
      };
      const marker = new live.sdk.Marker({
        position: [view.longitude, view.latitude],
        content: element,
        anchor: 'center',
        zIndex: view.selected ? 180 : 110,
        title: view.name,
        map: live.map,
      });
      markers.current.set(view.key, { marker, element, view });
    }
  }, [live]);

  const scheduleMarkers = useCallback(() => {
    if (frame.current !== null) return;
    frame.current = window.requestAnimationFrame(() => {
      frame.current = null;
      renderMarkers();
    });
  }, [renderMarkers]);

  useEffect(() => {
    if (!live) return;
    scheduleMarkers();
  }, [live, items, selected, scheduleMarkers]);

  useEffect(() => {
    if (!live) return;
    const { map } = live;
    // 只有用户拖动结束才发起周边查询。缩放、定位和选点移动都只更新视口。
    const afterDrag = () => {
      const center = map.getCenter();
      const next = { longitude: center.getLng(), latitude: center.getLat() };
      if (shouldSearchAfterPan(searchPointRef.current, next)) onCenterChangeRef.current?.(next);
    };
    const events = ['zoomchange', 'zoomend', 'moveend'] as const;
    for (const event of events) map.on(event, scheduleMarkers);
    map.on('dragend', afterDrag);
    const resize = new ResizeObserver(scheduleMarkers);
    if (el.current) resize.observe(el.current);
    return () => {
      resize.disconnect();
      for (const event of events) map.off(event, scheduleMarkers);
      map.off('dragend', afterDrag);
    };
  }, [live, scheduleMarkers]);

  useEffect(() => {
    if (!live) return;
    live.map.setZoomAndCenter(15, [center.longitude, center.latitude], true);
  }, [live, center]);

  useEffect(() => {
    if (!live || !userLocation) return;
    const dot = document.createElement('span');
    dot.className = 'explore-position';
    const marker = new live.sdk.Marker({
      position: [userLocation.longitude, userLocation.latitude],
      content: dot,
      anchor: 'center',
      title: '当前位置',
      zIndex: 200,
      map: live.map,
    });
    return () => marker.setMap(null);
  }, [live, userLocation]);

  useEffect(() => {
    const current = items.find((place) => place.id === selected);
    if (!live || !current) return;
    live.map.setCenter([current.longitude, current.latitude]);
  }, [live, items, selected]);

  return (
    <div className="explore-map">
      <div ref={el} className="explore-canvas" aria-label="附近地点地图" />
      {live && <div ref={ruler} className="explore-scale" aria-label="当前地图比例尺" />}
      {live && userLocation && (
        <button
          type="button"
          className="explore-recenter"
          aria-label="回到我的位置"
          title="回到我的位置"
          onClick={() => {
            onCenterChangeRef.current?.(userLocation);
            live.map.setZoomAndCenter(16, [userLocation.longitude, userLocation.latitude], true);
          }}
        >
          <span className="explore-recenter-dot" aria-hidden="true" />
          我的位置
        </button>
      )}
      {!live && (
        <div className="explore-map-status" role="status">
          {failed ? '地图暂时无法加载' : '正在加载地图…'}
          {failed && (
            <button
              onClick={() => {
                setFailed(false);
                retry((value) => value + 1);
              }}
            >
              重试地图
            </button>
          )}
        </div>
      )}
    </div>
  );
}
