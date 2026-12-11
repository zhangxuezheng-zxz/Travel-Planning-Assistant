import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  FootprintEntry,
  FootprintMapData,
  FootprintMapLocation,
  Journal,
  PublicUser,
  Trip,
} from '@travel/shared';
import type { ApiClient } from '../../lib/api-client';
import AtlasMap, { NATIONAL_ADCODE } from './AtlasMap';
import FootprintList from './FootprintList';
import FootprintEntryForm from './FootprintEntryForm';
import { featureAt, featureContains, type AtlasFeature } from './atlas-geo';
import { readMemoryTitle } from './memory-title';
import countries from './countries.json';

async function readAll<T>(client: ApiClient, path: string, signal: AbortSignal) {
  const items: T[] = [];
  for (let page = 1; ; page++) {
    const result = await client.request<{ items: T[]; total: number }>(
      `${path}?page=${page}&pageSize=100`,
      { signal },
    );
    items.push(...result.items);
    if (!result.items.length || items.length >= result.total) return items;
  }
}
type Selection = { name: string; matches: (entry: FootprintEntry) => boolean };
export default function FootprintMapView({
  client,
  user,
  onProfile,
}: {
  client: ApiClient;
  user: PublicUser;
  onProfile: () => void;
}) {
  const [data, setData] = useState<{
    map: FootprintMapData;
    entries: FootprintEntry[];
    journals: Journal[];
    trips: Trip[];
  } | null>(null);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState('');
  const [scope, setScope] = useState(NATIONAL_ADCODE);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [year, setYear] = useState('');
  const [tagQuery, setTagQuery] = useState('');
  const [tripFilter, setTripFilter] = useState('');
  const [editing, setEditing] = useState<FootprintEntry | null | undefined>(undefined);
  const [height, setHeight] = useState(19);
  const container = useRef<HTMLElement>(null);
  const drag = useRef<{ y: number; height: number; moved: boolean } | null>(null);
  const changed = () => setVersion((v) => v + 1);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    Promise.all([
      client.request<FootprintMapData>('/footprints/map?includeLocations=true', {
        signal: controller.signal,
      }),
      readAll<FootprintEntry>(client, '/footprints', controller.signal),
      readAll<Journal>(client, '/journals', controller.signal),
      readAll<Trip>(client, '/trips', controller.signal),
    ])
      .then(([map, entries, journals, trips]) => {
        if (!controller.signal.aborted)
          setData({
            map,
            entries: entries
              .map(readMemoryTitle)
              .sort(
                (a, b) =>
                  b.recordedOn.localeCompare(a.recordedOn) ||
                  b.createdAt.localeCompare(a.createdAt),
              ),
            journals,
            trips,
          });
      })
      .catch((e: Error) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [client, version]);
  const countryCount = useMemo(
    () =>
      new Set(
        data?.map.locations
          .map((l) =>
            l.provinceAdcode
              ? 'CHN'
              : featureAt(countries.features, l.longitude, l.latitude)?.properties.adcode,
          )
          .filter(Boolean),
      ).size,
    [data],
  );
  const entries =
    data?.entries.filter(
      (e) =>
        (!selection || selection.matches(e)) &&
        e.recordedOn.startsWith(year) &&
        (!tagQuery.trim() ||
          (e.tags ?? []).some((tag) =>
            tag.toLocaleLowerCase().includes(tagQuery.trim().toLocaleLowerCase()),
          )) &&
        (!tripFilter || (e.tripIds ?? []).includes(tripFilter)),
    ) ?? [];
  function select(value: Selection) {
    setSelection(value);
    setYear('');
    setHeight(46);
    setEditing(undefined);
  }
  function openLocation(l: FootprintMapLocation) {
    const ids = new Set(l.entryIds);
    select({
      name: l.placeName || l.cityName || '此地点',
      matches: (e) => {
        if (ids.size) return ids.has(e.id);
        if (e.poiId) return e.poiId === l.poiId;
        const dx =
          ((e.mapLongitude ?? e.longitude) - l.longitude) * Math.cos((l.latitude * Math.PI) / 180);
        return Math.hypot(dx, (e.mapLatitude ?? e.latitude) - l.latitude) * 111195 <= 50;
      },
    });
  }
  function openRegion(code: string, name: string, feature: AtlasFeature) {
    select({
      name,
      matches: (e) =>
        e.provinceAdcode === code ||
        e.cityAdcode === code ||
        featureContains(feature, e.mapLongitude ?? e.longitude, e.mapLatitude ?? e.latitude),
    });
    if (scope === NATIONAL_ADCODE) {
      setScope(code);
      setHeight(19);
    }
  }
  function switchMap(next: string) {
    setScope(next);
    setSelection(null);
    setYear('');
    setHeight(19);
  }
  const name = user.displayName || '旅行者';
  return (
    <main className="memory-atlas" ref={container}>
      <header className="memory-header">
        <button className="memory-profile" onClick={onProfile} aria-label={`${name}的个人资料`}>
          <span>{Array.from(name)[0]}</span>
          <strong>{name}</strong>
        </button>
        <dl>
          {[
            ['国家', countryCount],
            ['城市', data?.map.summary.cityCount],
            ['回忆', data?.entries.length],
          ].map(([label, count]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{data ? count : '—'}</dd>
            </div>
          ))}
        </dl>
      </header>
      {scope !== NATIONAL_ADCODE && scope !== 'world' && (
        <button
          type="button"
          className="memory-map-back"
          onClick={() => switchMap(NATIONAL_ADCODE)}
        >
          ← 返回全国地图
        </button>
      )}
      <nav className="memory-scope" aria-label="地图范围">
        {[
          ['world', '世界'],
          [NATIONAL_ADCODE, '中国'],
        ].map(([id, label]) => (
          <button
            key={id}
            aria-pressed={id === 'world' ? scope === id : scope !== 'world'}
            onClick={() => switchMap(id)}
          >
            {label}
          </button>
        ))}
      </nav>
      <AtlasMap
        key={scope}
        adcode={scope}
        locations={data?.map.locations ?? []}
        onSelectLocation={openLocation}
        onSelectRegion={openRegion}
      />
      <section className="memory-drawer" style={{ height: `${height}%` }} aria-label="回忆录">
        <button
          className="memory-grip"
          aria-label="展开或收起回忆录"
          aria-expanded={height > 25}
          onPointerDown={(e) => {
            drag.current = { y: e.clientY, height, moved: false };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            const start = drag.current;
            if (!start || !container.current) return;
            const delta = start.y - e.clientY;
            if (Math.abs(delta) > 4) start.moved = true;
            if (start.moved)
              setHeight(
                Math.max(
                  19,
                  Math.min(89, start.height + (100 * delta) / container.current.clientHeight),
                ),
              );
          }}
          onPointerCancel={() => {
            drag.current = null;
          }}
          onPointerUp={() => {
            if (drag.current && !drag.current.moved) setHeight(height > 25 ? 19 : 72);
            drag.current = null;
          }}
          onClick={(e) => {
            if (e.detail === 0) setHeight(height > 25 ? 19 : 72);
          }}
        >
          <span />
        </button>
        <div className="memory-drawer-title">
          <div>
            <h1>{editing === undefined ? '回忆录' : editing ? '编辑回忆' : '写回忆'}</h1>
            {editing === undefined && selection && <small>{selection.name}</small>}
          </div>
          {editing === undefined && (
            <button
              className="primary-button memory-compose"
              onClick={() => {
                setEditing(null);
                setHeight(89);
              }}
            >
              ＋ 写回忆
            </button>
          )}
        </div>
        <div className="memory-scroll" key={editing === undefined ? 'list' : 'editor'}>
          {editing !== undefined ? (
            <FootprintEntryForm
              key={editing?.id ?? 'new'}
              client={client}
              initialEntry={editing}
              onMediaChanged={changed}
              onCancel={() => setEditing(undefined)}
              onSaved={() => {
                changed();
                setSelection(null);
                setYear('');
                setEditing(undefined);
              }}
            />
          ) : (
            <>
              {error && (
                <p role="alert">
                  {error} <button onClick={changed}>重试</button>
                </p>
              )}
              {!data && !error && <p role="status">正在读取回忆…</p>}
              {data && (
                <>
                  <div className="memory-filter">
                    <select
                      aria-label="按到访年份筛选"
                      value={year}
                      onChange={(e) => setYear(e.target.value)}
                    >
                      <option value="">全部年份</option>
                      {[...new Set(data.entries.map((e) => e.recordedOn.slice(0, 4)))].map((y) => (
                        <option key={y}>{y}</option>
                      ))}
                    </select>
                    <select
                      aria-label="按行程筛选"
                      value={tripFilter}
                      onChange={(e) => setTripFilter(e.target.value)}
                    >
                      <option value="">全部行程</option>
                      {data.trips.map((trip) => (
                        <option key={trip.id} value={trip.id}>
                          {trip.title}
                        </option>
                      ))}
                    </select>
                    <input
                      type="search"
                      aria-label="搜索标签"
                      placeholder="搜索标签"
                      value={tagQuery}
                      onChange={(e) => setTagQuery(e.target.value)}
                    />
                    {selection && <button onClick={() => setSelection(null)}>查看全部地点</button>}
                  </div>
                  <FootprintList
                    items={entries}
                    journals={data.journals}
                    trips={data.trips}
                    client={client}
                    onChanged={changed}
                    onEdit={(e) => {
                      setEditing(e);
                      setHeight(89);
                    }}
                  />
                </>
              )}
            </>
          )}
        </div>
      </section>
    </main>
  );
}
