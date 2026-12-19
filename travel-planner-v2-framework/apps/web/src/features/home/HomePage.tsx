import { locateDevice, permission } from '../../lib/device-preferences';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Destination, PageResult, Place } from '@travel/shared';
import type { ApiClient } from '../../lib/api-client';
import { wgs84ToGcj02 } from '../../lib/coords';
import ExploreMap, { HomeIcon } from './ExploreMap';
import CitySearch from './CitySearch';
import { distanceLabel, type NearbyPlace, type Point } from './nearby';
import AssistantSheet from './AssistantSheet';
import HomeChatPanel from './HomeChatPanel';
import './home.css';
const filters = ['全部', '景点', '美食', '住宿'] as const;
type ExploreMode = 'nearby' | 'city';
const CITY_RADIUS_KM = 50;
const NEARBY_RADIUS_KM = 10;
function samePoint(a: Point, b: Point) {
  return Math.abs(a.longitude - b.longitude) < 0.0002 && Math.abs(a.latitude - b.latitude) < 0.0002;
}
export interface HomePageProps {
  client: ApiClient;
}
export default function HomePage({ client }: HomePageProps) {
  const [point, setPoint] = useState<Point | null>(null);
  const [mapCenter, setMapCenter] = useState<Point | null>(null);
  const [userLocation, setUserLocation] = useState<Point | null>(null);
  const [location, setLocation] = useState(''),
    [locationMsg, setLocationMsg] = useState('');
  const [cityId, setCityId] = useState(''),
    [locatedId, setLocatedId] = useState(''),
    [cities, setCities] = useState<Destination[]>([]),
    [provinces, setProvinces] = useState<Destination[]>([]),
    [places, setPlaces] = useState<Place[]>([]),
    [catalogMsg, setCatalogMsg] = useState('');
  const [items, setItems] = useState<NearbyPlace[]>([]),
    [searchMsg, setSearchMsg] = useState(''),
    [retry, setRetry] = useState(0);
  const [filter, setFilter] = useState<(typeof filters)[number]>('全部'),
    [selected, select] = useState<string | null>(null);
  const attempt = useRef(0);
  const [manual, setManual] = useState(false);
  const [mode, setMode] = useState<ExploreMode>('nearby');
  const [locating, setLocating] = useState(false);
  async function chooseCity(id: string) {
    const dest = cities.find((c) => c.id === id);
    if (!dest) return;
    const request = ++attempt.current;
    // 先切换城市：地图/周边依赖高德，不能因为地图不可用就让选择失败。
    setManual(true);
    setMode('city');
    setCityId(id);
    setLocatedId(id);
    setLocation(dest.name);
    setLocationMsg('');
    select(null);
    try {
      const center = await client.request<Point>('/home/explore', {
        body: { adcode: dest.adcode },
      });
      if (request !== attempt.current) return;
      setMapCenter(center);
      setPoint(center);
    } catch {
      if (request === attempt.current) {
        setPoint(null);
        setLocationMsg('地图中心暂时不可用，已切换到该城市的景点目录；周边搜索需要配置高德 Key。');
      }
    }
  }
  function locationFailed(message: string) {
    setLocating(false);
    setLocationMsg(message);
  }
  const locate = useCallback(() => {
    const id = ++attempt.current;
    if (!window.isSecureContext) {
      locationFailed(
        '当前页面不是安全来源，浏览器不会允许定位。请用 http://localhost:5173 打开，或使用 HTTPS。',
      );
      return;
    }
    if (!navigator.geolocation) {
      locationFailed('此浏览器不支持定位。');
      return;
    }
    setLocating(true);
    setLocationMsg('正在定位…');
    locateDevice(
      async ({ coords }) => {
        if (attempt.current !== id) return;
        const gcj = wgs84ToGcj02(coords.longitude, coords.latitude);
        setManual(false);
        setMode('nearby');
        setMapCenter(gcj);
        setPoint(gcj);
        setUserLocation(gcj);
        select(null);
        setLocation('当前位置');
        setLocatedId('');
        setLocationMsg('');
        try {
          const data = await client.request<{ placeName: string; cityId: string | null }>(
            '/locations/reverse',
            { body: { coordinates: { ...gcj, coordinateSystem: 'GCJ-02' } } },
          );
          if (attempt.current !== id) return;
          setLocation(data.placeName || '当前位置');
          setLocatedId(data.cityId || '');
          if (data.cityId) setCityId(data.cityId);
          setLocating(false);
        } catch {
          if (attempt.current === id) {
            setLocating(false);
            setLocationMsg('已获取坐标，暂时无法识别城市，请手动选择城市。');
          }
        }
      },
      (e) => {
        if (attempt.current !== id) return;
        setLocating(false);
        if (e.code === 1) {
          locationFailed(
            '未获得定位权限：请点浏览器地址栏左侧的权限图标，允许本站使用位置后重试；也可以直接搜索城市。',
          );
        } else if (e.code === 3) {
          locationFailed('定位超时，请到信号更好的位置重试，或直接搜索城市。');
        } else {
          locationFailed('暂时无法获取当前位置，请稍后重试，或直接搜索城市。');
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  }, [client]);
  useEffect(() => {
    // 只有用户之前允许过定位才自动定位；否则先把城市搜索交给用户，避免每次打开都被权限弹窗和失败信息打扰。
    if (permission('location') === 'yes') locate();
    return () => {
      attempt.current++;
    };
  }, [locate]);
  useEffect(() => {
    let active = true;
    async function loadDestinations(level: 'province' | 'city') {
      // 目录里有近 400 个城市，必须分页取全；页面优先展示省份，再展开地级市。
      const items: Destination[] = [];
      for (let page = 1; ; page += 1) {
        const result = await client.request<PageResult<Destination>>(
          `/destinations?level=${level}&page=${page}&pageSize=100`,
        );
        items.push(...result.items);
        if (!result.items.length || items.length >= result.total) break;
      }
      items.sort((a, b) => a.adcode.localeCompare(b.adcode) || a.name.localeCompare(b.name));
      return items;
    }
    async function loadAll() {
      const [cityResult, provinceResult] = await Promise.allSettled([
        loadDestinations('city'),
        loadDestinations('province'),
      ]);
      if (!active) return;
      if (cityResult.status === 'fulfilled') setCities(cityResult.value);
      if (provinceResult.status === 'fulfilled') setProvinces(provinceResult.value);
      if (cityResult.status === 'rejected') setCatalogMsg('城市目录暂时无法读取。');
    }
    void loadAll();
    return () => {
      active = false;
    };
  }, [client]);
  useEffect(() => {
    if (!cityId) return;
    let active = true;
    setPlaces([]);
    setCatalogMsg('正在读取景点…');
    client
      .request<PageResult<Place>>(`/places?cityId=${encodeURIComponent(cityId)}&pageSize=20`)
      .then((p) => {
        if (active) {
          setPlaces(p.items);
          setCatalogMsg(p.items.length ? '' : '该城市暂无目录景点。');
        }
      })
      .catch(() => {
        if (active) setCatalogMsg('城市景点暂时无法读取。');
      });
    return () => {
      active = false;
    };
  }, [cityId, client]);
  useEffect(() => {
    if (!point) return;
    let active = true;
    const radiusKm = mode === 'city' ? CITY_RADIUS_KM : NEARBY_RADIUS_KM;
    setSearchMsg(mode === 'city' ? '正在查找城市地点…' : '正在查找附近地点…');
    client
      .request<{ items: NearbyPlace[]; failed: boolean }>('/home/explore', {
        body: { coordinates: { ...point, coordinateSystem: 'GCJ-02' }, radiusKm },
      })
      .then((r) => {
        if (active) {
          setItems(r.items);
          select((previous) =>
            previous && r.items.some((place) => place.id === previous) ? previous : null,
          );
          setSearchMsg(r.failed ? '部分周边搜索未成功。' : '');
        }
      })
      .catch(() => {
        if (active) setSearchMsg('周边搜索暂时不可用。');
      });
    return () => {
      active = false;
    };
  }, [client, point, retry, mode]);
  const visible = useMemo(
    () => items.filter((p) => p.kind !== '车站' && (filter === '全部' || p.kind === filter)),
    [items, filter],
  );
  const current = visible.find((p) => p.id === selected),
    city = cities.find((c) => c.id === cityId),
    locatedCity = cities.find((c) => c.id === locatedId);
  const stations = items.filter((p) => p.kind === '车站');
  const [allResults, setAllResults] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const choose = useCallback((id: string) => {
    select(id);
    setExpanded(false);
  }, []);
  const handleCenterChange = useCallback(
    (next: Point) => {
      if (point && samePoint(point, next)) return;
      setManual(true);
      setMode('nearby');
      setPoint(next);
      select(null);
    },
    [point],
  );
  return (
    <main className="home-page explore-home">
      <header className="explore-header">
        <h1>旅行助手</h1>
        <button onClick={locate} title="使用当前位置" disabled={locating}>
          ◎ {locating ? '定位中…' : locatedCity?.name || location || '定位当前位置'}
        </button>
      </header>
      {locationMsg && (
        <p role="status" className="explore-muted">
          {locationMsg}
        </p>
      )}
      <div className="explore-city-picker">
        <svg
          width="21"
          height="21"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <circle cx="10" cy="10" r="7" />
          <path d="m15 15 6 6" />
        </svg>
        <CitySearch
          cities={cities}
          provinces={provinces}
          value={cityId}
          onSelect={(id) => void chooseCity(id)}
          placeholder="搜索目的地城市"
          ariaLabel="选择城市"
        />
      </div>
      {!point && !cityId ? (
        <section className="explore-welcome">
          <svg width="72" height="72" viewBox="0 0 72 72" aria-hidden="true">
            <circle cx="36" cy="36" r="34" fill="var(--color-brand-soft)" />
            <circle cx="36" cy="36" r="27" fill="white" stroke="currentColor" strokeOpacity=".22" />
            <path
              d="M36 12v5m19 19h5M36 55v5M12 36h5"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <path d="M49 22 39 40 23 50 32 32Z" fill="currentColor" />
            <path d="M23 50 32 32 39 40Z" fill="currentColor" opacity="0.6" />
            <circle cx="36" cy="36" r="2.5" fill="white" />
          </svg>
          <h2>{locating ? '正在定位…' : '想去哪里？'}</h2>
          <p>搜索城市，或使用当前位置探索附近。</p>
          {catalogMsg && <p role="status">{catalogMsg}</p>}
        </section>
      ) : (
        <>
          <div className="explore-filters" aria-label="地点分类">
            {filters.map((f) => (
              <button
                aria-pressed={f === filter}
                key={f}
                onClick={() => {
                  setFilter(f);
                  setAllResults(false);
                  select(null);
                }}
              >
                {f}
              </button>
            ))}
          </div>
          {point && mapCenter && (
            <ExploreMap
              center={mapCenter}
              searchPoint={point}
              userLocation={userLocation}
              items={visible}
              selected={selected}
              onSelect={choose}
              onCenterChange={handleCenterChange}
            />
          )}
          {current && (
            <section className="explore-selection" aria-label="选中地点" aria-live="polite">
              <div>
                <h3>{current.name}</h3>
                <p>
                  {current.intro} · {mode === 'city' ? '距市中心' : '直线'}
                  {distanceLabel(current.distance)}
                </p>
              </div>
              <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                {expanded ? '收起详情' : '地点详情'}
              </button>
              {expanded && (
                <p className="explore-address">
                  {current.address || '暂无详细地址'} ·{' '}
                  <a
                    target="_blank"
                    rel="noreferrer"
                    href={`https://uri.amap.com/marker?position=${current.longitude},${current.latitude}&name=${encodeURIComponent(current.name)}&coordinate=gaode`}
                  >
                    在高德查看
                  </a>
                </p>
              )}
            </section>
          )}
          <section className="explore-section">
            <div className="explore-heading">
              <h2>{mode === 'city' ? '城市推荐' : manual ? '地图中心附近' : '附近推荐'}</h2>
              {point && <small>{mode === 'city' ? '整座城市' : '10 公里'}</small>}
            </div>
            {searchMsg && (
              <p role="status">
                {searchMsg}
                {searchMsg.includes('暂时') || searchMsg.includes('成功') ? (
                  <button onClick={() => setRetry((v) => v + 1)}>重试</button>
                ) : null}
              </p>
            )}
            {visible.length ? (
              <ul className="explore-list">
                {(allResults ? visible : visible.slice(0, 4)).map((p) => (
                  <li key={p.id}>
                    <button
                      aria-pressed={selected === p.id}
                      onClick={() => {
                        choose(p.id);
                        document.querySelector('.explore-map')?.scrollIntoView({ block: 'center' });
                      }}
                    >
                      <HomeIcon kind={p.kind} />
                      <span>
                        <strong>{p.name}</strong>
                        <small>{p.intro}</small>
                      </span>
                      <small>
                        {mode === 'city'
                          ? `距市中心 ${distanceLabel(p.distance)}`
                          : distanceLabel(p.distance)}
                      </small>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              !searchMsg && (
                <p>
                  {point
                    ? mode === 'city'
                      ? '该城市暂无该分类地点。'
                      : '附近暂无该分类地点。'
                    : '开启定位后可查看附近地点。'}
                </p>
              )
            )}
            {visible.length > 4 && (
              <button className="explore-more" onClick={() => setAllResults(!allResults)}>
                {allResults ? '收起地点' : `查看全部 ${visible.length} 个地点`}
              </button>
            )}
          </section>
          <details className="explore-module">
            <summary>当地出行</summary>
            {stations.length ? (
              stations.map((p) => (
                <p key={p.id}>
                  {p.name} · 直线{distanceLabel(p.distance)}
                </p>
              ))
            ) : (
              <p>{point ? '暂无附近站点信息。' : '开启定位后可查看附近公交和地铁站。'}</p>
            )}
          </details>
          <details className="explore-module">
            <summary>城市特色</summary>
            <div className="explore-city-inline">
              <span>探索城市</span>
              <CitySearch
                cities={cities}
                provinces={provinces}
                value={cityId}
                onSelect={(id) => {
                  const dest = cities.find((c) => c.id === id);
                  if (!dest) return;
                  setCityId(id);
                  setLocation(dest.name);
                }}
                placeholder="搜索城市"
                ariaLabel="探索城市"
              />
            </div>
            {catalogMsg && <p role="status">{catalogMsg}</p>}
            {places.map((p) => (
              <details className="explore-catalog" key={p.id}>
                <summary>{p.name}</summary>
                <p>{[p.description, p.address].filter(Boolean).join(' · ') || p.category}</p>
              </details>
            ))}
          </details>
        </>
      )}
      <AssistantSheet>
        <HomeChatPanel
          cityNames={new Map(cities.map((city) => [city.id, city.name]))}
          client={client}
          cityId={cityId || undefined}
          cityName={city?.name || location || undefined}
          places={places}
          nearbyNames={cityId === locatedId ? visible.map((p) => p.name) : undefined}
        />
      </AssistantSheet>
    </main>
  );
}
