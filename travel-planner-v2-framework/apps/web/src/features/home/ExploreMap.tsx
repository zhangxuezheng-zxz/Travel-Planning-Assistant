import { useEffect, useState, useRef } from 'react';
import { loadAmap } from '../footprints/map-adapter';
import type { Kind, NearbyPlace, Point } from './nearby';
const paths: Record<Kind, string> = {
  景点: 'M2 19l7-12 4 7 3-5 6 10H2z',
  美食: 'M4 3v6c0 4 6 4 6 0V3M7 3v18M19 3c-4 3-5 8-3 10h3m0-10v18',
  住宿: 'M3 5v15m18-7v7M3 16h18v-4a2 2 0 00-2-2h-7v6M5 10a2 2 0 104 0 2 2 0 10-4 0z',
  车站: 'M5 4h14v13H5zM5 11h14M7 18l-2 3m12-3 2 3',
};
export function HomeIcon({ kind }: { kind: Kind }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d={paths[kind]} />
    </svg>
  );
}
type SDK = Awaited<ReturnType<typeof loadAmap>>;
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
  const [live, setLive] = useState<{ sdk: SDK; map: InstanceType<SDK['Map']> } | null>(null);
  const [failed, setFailed] = useState(false),
    [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    let map: InstanceType<SDK['Map']> | undefined;
    loadAmap()
      .then((sdk) => {
        if (active && el.current) {
          map = new sdk.Map(el.current, {
            zoom: 15,
            center: [initialCenter.current.longitude, initialCenter.current.latitude],
            viewMode: '2D',
            resizeEnable: true,
            scrollWheel: true,
            touchZoom: true,
          });
          setLive({ sdk, map });
        }
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      map?.destroy();
    };
  }, [attempt]);
  useEffect(() => {
    // 只有选城或重新定位才重置视图。地图交互更新的是周边搜索坐标。
    live?.map.setZoomAndCenter(15, [center.longitude, center.latitude], true);
  }, [live, center]);
  useEffect(() => {
    if (!live || !onCenterChange) return;
    const handleMoveEnd = () => {
      const center = live.map.getCenter();
      const next = { longitude: center.getLng(), latitude: center.getLat() };
      // 程序定位到搜索中心也会触发 moveend；同一处无需重复搜索。
      if (
        Math.abs(next.longitude - searchPoint.longitude) < 0.0002 &&
        Math.abs(next.latitude - searchPoint.latitude) < 0.0002
      )
        return;
      onCenterChange(next);
    };
    live.map.on('moveend', handleMoveEnd);
    return () => live.map.off('moveend', handleMoveEnd);
  }, [live, onCenterChange, searchPoint]);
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
    if (!live) return;
    const markers = items.map((p) => {
      const button = document.createElement('button');
      button.className = 'explore-pin';
      button.dataset.kind = p.kind;
      button.setAttribute('aria-label', p.name);
      button.setAttribute('aria-pressed', String(selected === p.id));
      button.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7"><path d="${paths[p.kind]}"/></svg>`;
      button.onclick = () => onSelect(p.id);
      return new live.sdk.Marker({
        position: [p.longitude, p.latitude],
        content: button,
        anchor: 'center',
        zIndex: selected === p.id ? 180 : 110,
        map: live.map,
      });
    });
    return () => markers.forEach((m) => m.setMap(null));
  }, [live, items, selected, onSelect]);
  useEffect(() => {
    const p = items.find((p) => p.id === selected);
    if (live && p) live.map.setCenter([p.longitude, p.latitude]);
  }, [live, items, selected]);
  return (
    <div className="explore-map">
      <div ref={el} className="explore-canvas" aria-label="附近地点地图" />
      {live && userLocation && (
        <button
          type="button"
          className="explore-recenter"
          aria-label="回到我的位置"
          title="回到我的位置"
          onClick={() =>
            live.map.setZoomAndCenter(16, [userLocation.longitude, userLocation.latitude], true)
          }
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
                retry((v) => v + 1);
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
