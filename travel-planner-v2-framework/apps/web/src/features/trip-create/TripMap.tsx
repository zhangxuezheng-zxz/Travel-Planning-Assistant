import { useEffect, useRef, useState } from 'react';
import { isMapConfigured, loadAmap } from '../footprints/map-adapter';

type Point = [number, number];
type Amap = Awaited<ReturnType<typeof loadAmap>>;

export interface TripPin {
  id: string;
  number: number;
  label: string;
  position: Point;
  color: string;
  kind?: 'stay';
}

export interface TripLine {
  id: string;
  color: string;
  paths: Point[][];
}

export default function TripMap({
  pins,
  showNames,
  lines,
  selected,
  selectedLine,
  onSelect,
  onSelectLine,
  onOverview,
}: {
  pins: TripPin[];
  showNames?: boolean;
  lines: TripLine[];
  selected: string | null;
  selectedLine: string | null;
  onSelect: (id: string, trigger: HTMLButtonElement) => void;
  onSelectLine: (id: string) => void;
  onOverview: () => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const liveMap = useRef<InstanceType<Amap['Map']> | null>(null);
  const labels = useRef(new Map<string, HTMLButtonElement>());
  const markers = useRef<InstanceType<Amap['Marker']>[]>([]);
  const polylines = useRef<{ id: string; overlay: InstanceType<Amap['Polyline']> }[]>([]);
  const [instance, setInstance] = useState<{ sdk: Amap; map: InstanceType<Amap['Map']> } | null>(
    null,
  );
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [overviewRequest, setOverviewRequest] = useState(0);
  const configured = isMapConfigured();
  const detailMap = showNames !== undefined;
  const hasActiveLine = lines.some(({ id }) => id === selectedLine);

  useEffect(() => {
    const element = container.current;
    if (!configured || !element) return;
    let active = true;
    void loadAmap()
      .then((sdk) => {
        if (!active) return;
        const map = new sdk.Map(element, { viewMode: '2D', zoom: 12, resizeEnable: true });
        liveMap.current = map;
        setInstance({ sdk, map });
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      liveMap.current?.destroy();
      liveMap.current = null;
    };
  }, [attempt, configured]);

  useEffect(() => {
    if (!instance || instance.map !== liveMap.current) return;
    const { sdk, map } = instance;
    const overlays = pins.map(({ id, number, label, position, color, kind }) => {
      const element = document.createElement('button');
      element.type = 'button';
      element.className = 'trip-map-pin';
      if (kind !== 'stay') element.dataset.tour = 'pin';
      element.style.backgroundColor = color;
      element.textContent = kind === 'stay' ? '住' : String(number);
      element.title = label;
      if (showNames) {
        const name = document.createElement('span');
        name.className = 'voyage-pin-label';
        name.style.visibility = 'hidden';
        name.textContent = label.replace(/^住宿 · /, '');
        element.append(name);
      }
      element.setAttribute('aria-label', label);
      element.addEventListener('click', () => onSelect(id, element));
      labels.current.set(id, element);
      return new sdk.Marker({ position, content: element, anchor: 'center', map });
    });
    markers.current = overlays;
    // 以渲染后的标记位置避让，缩放和平移后重新选择标签方向。
    let frame = 0;
    const arrange = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const bounds = container.current?.getBoundingClientRect();
        if (!bounds) return;
        const pinsOnScreen = Array.from(labels.current.values());
        const occupied = pinsOnScreen.map((pin) => pin.getBoundingClientRect());
        const stage = container.current?.closest('.trip-map-stage');
        stage?.querySelectorAll('.voyage-route-only, .voyage-hotel').forEach((control) => {
          occupied.push(control.getBoundingClientRect());
        });
        for (const pin of pinsOnScreen) {
          const label = pin.querySelector<HTMLElement>('.voyage-pin-label');
          if (!label) continue;
          label.style.visibility = 'hidden';
          for (const side of ['above', 'right', 'left', 'below']) {
            label.dataset.side = side;
            const box = label.getBoundingClientRect();
            if (
              !box.width ||
              box.left < bounds.left + 4 ||
              box.right > bounds.right - 4 ||
              box.top < bounds.top + 108 ||
              box.bottom > bounds.bottom - 90
            )
              continue;
            if (
              occupied.some(
                (r) =>
                  r.left < box.right + 2 &&
                  r.right > box.left - 2 &&
                  r.top < box.bottom + 2 &&
                  r.bottom > box.top - 2,
              )
            )
              continue;
            label.style.visibility = 'visible';
            occupied.push(box);
            break;
          }
        }
      });
    };
    if (showNames) {
      map.on('moveend', arrange);
      arrange();
    }
    return () => {
      cancelAnimationFrame(frame);
      if (showNames && map === liveMap.current) map.off('moveend', arrange);
      labels.current.clear();
      markers.current = [];
      if (map === liveMap.current) overlays.forEach((marker) => marker.setMap(null));
    };
  }, [instance, pins, onSelect, showNames]);

  useEffect(() => {
    if (!instance || instance.map !== liveMap.current) return;
    const { sdk, map } = instance;
    const overlays = lines.flatMap(({ id, paths, color }) =>
      paths.map((path) => {
        const highlighted = selectedLine === id;
        const overlay = new sdk.Polyline({
          path,
          map,
          strokeColor: highlighted ? '#084d55' : color,
          isOutline: true,
          outlineColor: '#ffffff',
          borderWeight: 1,
          lineJoin: 'round',
          lineCap: 'round',
          strokeWeight: highlighted ? 8 : 5,
          strokeOpacity: selectedLine && !highlighted ? 0.35 : 0.9,
          zIndex: highlighted ? 60 : 50,
          cursor: 'pointer',
        });
        overlay.on('click', () => onSelectLine(id));
        return { id, overlay };
      }),
    );
    polylines.current = overlays;
    return () => {
      polylines.current = [];
      if (map === liveMap.current) overlays.forEach(({ overlay }) => overlay.setMap(null));
    };
  }, [instance, lines, selectedLine, onSelectLine]);

  useEffect(() => {
    if (!instance || instance.map !== liveMap.current) return;
    for (const [id, element] of labels.current)
      element.setAttribute('aria-pressed', String(id === selected));
  }, [instance, pins, selected]);

  useEffect(() => {
    if (!instance || instance.map !== liveMap.current) return;
    const pin = pins.find((item) => item.id === selected);
    if (pin) {
      instance.map.setZoomAndCenter(15, pin.position, true);
      return;
    }
    if (selectedLine) {
      if (hasActiveLine) {
        const overlays = polylines.current
          .filter(({ id }) => id === selectedLine)
          .map(({ overlay }) => overlay);
        instance.map.setFitView(
          overlays,
          true,
          detailMap ? [135, 165, 58, 58] : [45, 45, 45, 45],
          16,
        );
      }
      return;
    }
    if (pins.length > 1) {
      instance.map.setFitView(
        [...markers.current, ...polylines.current.map(({ overlay }) => overlay)],
        true,
        !detailMap ? [48, 48, 48, 48] : [162, 160, 100, 100],
        !detailMap ? 16 : 15,
      );
    } else if (pins[0]) {
      instance.map.setZoomAndCenter(15, pins[0].position, true);
    }
  }, [instance, pins, hasActiveLine, selected, selectedLine, overviewRequest, detailMap, lines]);

  if (!configured) return <p className="trip-map-status">配置高德浏览器 Key 后可查看底图。</p>;
  return (
    <div className="trip-map-shell">
      <div
        ref={container}
        className="trip-map-canvas"
        role="region"
        aria-label="行程路线地图"
        hidden={failed}
      />
      {instance && !failed && pins.length === 1 && (
        <button
          type="button"
          className="trip-map-overview"
          onClick={() => {
            onOverview();
            setOverviewRequest((value) => value + 1);
          }}
        >
          {pins[0]?.kind === 'stay' ? '回到住宿' : '回到景点'}
        </button>
      )}
      {failed && (
        <div className="trip-map-status" role="alert">
          <p>高德底图暂时无法加载。</p>
          <button
            type="button"
            onClick={() => {
              setFailed(false);
              setAttempt((value) => value + 1);
            }}
          >
            重试底图
          </button>
        </div>
      )}
      {!instance && !failed && (
        <p className="trip-map-loading" role="status">
          正在加载高德底图…
        </p>
      )}
    </div>
  );
}
