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
  point,
  userPosition,
  items,
  selected,
  onSelect,
  onCenterChange,
}: {
  point: Point;
  userPosition: boolean;
  items: NearbyPlace[];
  selected: string | null;
  onSelect: (id: string) => void;
  onCenterChange?: (point: Point) => void;
}) {
  const initialCenter = useRef(point);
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
    if (live && point) live.map.setZoomAndCenter(15, [point.longitude, point.latitude]);
  }, [live, point]);
  useEffect(() => {
    if (!live || !onCenterChange) return;
    const handleMoveEnd = () => {
      const center = live.map.getCenter();
      const next = { longitude: center.getLng(), latitude: center.getLat() };
      // setZoomAndCenter 也会触发 moveend；中心没变时不要回写，避免请求循环。
      if (
        Math.abs(next.longitude - point.longitude) < 0.0002 &&
        Math.abs(next.latitude - point.latitude) < 0.0002
      )
        return;
      onCenterChange(next);
    };
    live.map.on('moveend', handleMoveEnd);
    return () => live.map.off('moveend', handleMoveEnd);
  }, [live, onCenterChange, point]);
  useEffect(() => {
    if (!live || !userPosition) return;
    const dot = document.createElement('span');
    dot.className = 'explore-position';
    const marker = new live.sdk.Marker({
      position: [point.longitude, point.latitude],
      content: dot,
      anchor: 'center',
      title: '当前位置',
      map: live.map,
    });
    return () => marker.setMap(null);
  }, [live, point, userPosition]);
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
