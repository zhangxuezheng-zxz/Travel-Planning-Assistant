import { useEffect, useId, useRef, useState, type ReactNode, type FormEvent } from 'react';
import type {
  FootprintPlaceSearchResult,
  Place,
  BPlaces,
  Trip,
  TripStateDocument,
} from '@travel/shared';
import type { TripDraftApi } from './trip-draft-client';
import { navigationUrl } from './trip-map-routes';
import { searchAmapPlaces } from '../footprints/map-adapter';
import { mergePackingCategory, updatePackingItem } from './trip-packing';
import type { PackingItem } from './trip-packing';
import './trip-tools.css';

const tools = [
  {
    id: 'stay',
    label: '住宿',
    title: '住宿信息',
    icon: 'M3 11l9-7 9 7M5 10v10h14V10M10 20v-6h4v6',
  },
  {
    id: 'traffic',
    label: '交通',
    title: '交通信息',
    icon: 'M5 17V7a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v10H5zM5 12h14m-12 5v3m10-3v3M8 15h.01M16 15h.01',
  },
  {
    id: 'guide',
    label: '攻略',
    title: '出行攻略',
    icon: 'M4 5h5a3 3 0 0 1 3 3v12a4 4 0 0 0-3-2H4zM20 5h-5a3 3 0 0 0-3 3v12a4 4 0 0 1 3-2h5z',
  },
  {
    id: 'share',
    label: '分享',
    title: '分享行程',
    icon: 'M12 16V3m-4 4 4-4 4 4M6 11H4v9h16v-9h-2',
  },
  {
    id: 'departure',
    label: '出发',
    title: '出发提醒',
    icon: 'M4 12h11m-4-4 4 4-4 4M5 5h14v14H5z',
  },
  {
    id: 'packing',
    label: '行李',
    title: '行李清单',
    icon: 'M9 7V4h6v3M5 7h14v13H5zM8 10v7m8-7v7m-9 3v1m10-1v1',
  },
] as const;

type ToolId = (typeof tools)[number]['id'];
export interface StayMapLocation {
  poiId: string;
  name: string;
  address: string;
  longitude: number;
  latitude: number;
}
interface TripNotes {
  stay: { name: string; address: string };
  stayLocation: StayMapLocation | null;
  packing: PackingItem[];
}
interface SuggestedPackingItem {
  id: string;
  title: string;
  reason: string;
}
interface TrafficLeg {
  id: string;
  label: string;
  duration: string;
  lines: string;
  details: ReactNode;
  navigation: string | null;
}
interface SharedDay {
  date: string;
  stops: { startTime: string; place?: { name: string } }[];
}

function PackingList({
  items,
  onChange,
  onRemove,
  reasons,
}: {
  items: PackingItem[];
  onChange: (item: PackingItem, packed: boolean) => void;
  onRemove?: (item: PackingItem) => void;
  reasons?: ReadonlyMap<string, string>;
}) {
  if (!items.length) return <p className="trip-tool-note">还没有自定义物品。</p>;
  return (
    <ul className="trip-tool-list">
      {items.map((item) => (
        <li className="trip-packing-item" key={item.id}>
          <label>
            <input
              type="checkbox"
              checked={item.packed}
              onChange={(event) => onChange(item, event.target.checked)}
            />
            <span>
              {item.label}
              {reasons?.get(item.id) && <small>{reasons.get(item.id)}</small>}
            </span>
          </label>
          {onRemove && (
            <button type="button" aria-label={`移除${item.label}`} onClick={() => onRemove(item)}>
              ×
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

function guideUrl(keyword: string) {
  return `https://www.xiaohongshu.com/search_result?${new URLSearchParams({ keyword })}`;
}

export default function TripTools({
  trip,
  cityName,
  guidePlace,
  days,
  trafficScope,
  trafficSummary,
  trafficLegs,
  transportMode,
  suggestedPacking,
  searchActivityLocations,
  onStayLocationChange,
  onLocateStay,
  onSelectLeg,
  modePicker,
  getState,
  saveState,
  preparation,
}: {
  trip: Trip;
  preparation?: ReactNode;
  cityName?: string;
  suggestedPacking: SuggestedPackingItem[];
  searchActivityLocations: TripDraftApi['searchActivityLocations'];
  onStayLocationChange: (location: StayMapLocation | null) => void;
  onLocateStay: () => void;
  guidePlace?: string;
  days: SharedDay[];
  trafficScope: string;
  trafficSummary: string;
  trafficLegs: TrafficLeg[];
  transportMode: BPlaces.RouteMode;
  onSelectLeg: (id: string) => void;
  modePicker: ReactNode;
  getState: () => Promise<TripStateDocument>;
  saveState: (patch: Partial<TripStateDocument>) => Promise<TripStateDocument>;
}) {
  const panelId = useId();
  const buttons = useRef(new Map<ToolId, HTMLButtonElement>());
  const shareField = useRef<HTMLTextAreaElement>(null);
  const [notes, setNotes] = useState<TripNotes>(() => ({
    stay: { name: '', address: '' },
    stayLocation: null,
    packing: [],
  }));
  const [stay, setStay] = useState(notes.stay);
  const [stayCoordinates, setStayCoordinates] = useState<StayMapLocation | null>(null);
  const [packingInput, setPackingInput] = useState('');
  const [stayQuery, setStayQuery] = useState('');
  const [stayResults, setStayResults] = useState<FootprintPlaceSearchResult[]>([]);
  const [staySearching, setStaySearching] = useState(false);
  const [active, setActive] = useState<ToolId | null>(null);
  const [feedback, setFeedback] = useState('');
  const notesRef = useRef(notes);
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve());
  const [savingNotes, setSavingNotes] = useState(false);

  // 住宿与行李清单存在服务端 trip_state，换设备也能接着用。
  useEffect(() => {
    let active = true;
    getState()
      .then((state) => {
        if (!active) return;
        const candidate = state.stayLocation;
        const stayLocation =
          candidate &&
          Number.isFinite(Number(candidate.longitude)) &&
          Number.isFinite(Number(candidate.latitude))
            ? {
                poiId: candidate.poiId ?? '',
                name: candidate.name,
                address: candidate.address,
                longitude: Number(candidate.longitude),
                latitude: Number(candidate.latitude),
              }
            : null;
        const loaded = { stay: state.stay, stayLocation, packing: state.packing };
        notesRef.current = loaded;
        setNotes(loaded);
        setStay(loaded.stay);
        setStayCoordinates(stayLocation);
        onStayLocationChange(stayLocation);
      })
      .catch(() => {
        if (active) setFeedback('住宿与行李清单读取失败，改动可能不会保存。');
      });
    return () => {
      active = false;
    };
  }, [getState, onStayLocationChange]);

  function closePanel() {
    if (active) buttons.current.get(active)?.focus();
    setActive(null);
    setFeedback('');
  }
  async function saveNotes(update: (current: TripNotes) => TripNotes, message = '') {
    const previous = notesRef.current;
    const next = update(previous);
    const patch: Partial<TripStateDocument> = {};
    if (next.stay !== previous.stay) patch.stay = next.stay;
    if (next.stayLocation !== previous.stayLocation) patch.stayLocation = next.stayLocation;
    if (next.packing !== previous.packing) patch.packing = next.packing;
    notesRef.current = next;
    setNotes(next);
    setFeedback('正在保存…');
    setSavingNotes(true);
    const request = saveQueue.current.catch(() => undefined).then(() => saveState(patch));
    saveQueue.current = request;
    try {
      await request;
      setFeedback(message || '已保存');
      return true;
    } catch {
      setFeedback('保存失败，改动尚未同步。请重新保存或勾选以重试。');
      return false;
    } finally {
      if (saveQueue.current === request) setSavingNotes(false);
    }
  }

  useEffect(() => {
    const query = stayQuery.trim();
    setStayResults([]);
    setStaySearching(false);
    if (active !== 'stay' || query.length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setStaySearching(true);
      void searchActivityLocations(trip.id, query, controller.signal)
        .then((results) => {
          if (controller.signal.aborted || results.length) return results;
          return searchAmapPlaces(query, cityName ?? '全国');
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) throw error;
          return searchAmapPlaces(query, cityName ?? '全国');
        })
        .then((results) => {
          if (!controller.signal.aborted) {
            setStayResults(results);
            setFeedback(results.length ? '' : '未找到匹配地点，请补充酒店名称或具体地址。');
          }
        })
        .catch(() => {
          if (!controller.signal.aborted)
            setFeedback('住宿地点搜索暂不可用，请稍后重试或检查高德地点服务权限。');
        })
        .finally(() => {
          if (!controller.signal.aborted) setStaySearching(false);
        });
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [active, cityName, searchActivityLocations, stayQuery, trip.id]);

  function chooseStayLocation(result: FootprintPlaceSearchResult) {
    const location: StayMapLocation = {
      poiId: result.poiId,
      name: result.name,
      address: result.address,
      longitude: result.longitude,
      latitude: result.latitude,
    };
    const value = { name: result.name, address: result.address };
    setStay(value);
    setStayQuery('');
    setStayResults([]);
    onStayLocationChange(location);
    onLocateStay();
    closePanel();
    setStayCoordinates(location);
    saveNotes(
      (current) => ({
        ...current,
        stay: value,
        stayLocation: location,
      }),
      '已定位并保存住宿地点',
    );
  }

  const standardPacking: PackingItem[] = [
    { id: 'standard:identity', label: '身份证件', packed: false },
    { id: 'standard:power', label: '手机、充电器与充电宝', packed: false },
    { id: 'standard:tickets', label: '车票、机票与预约凭证', packed: false },
    { id: 'standard:medicine', label: '常用药品', packed: false },
  ];
  const contextPacking = suggestedPacking.map((item) => ({
    id: `context:${item.id}`,
    label: item.title,
    packed: false,
  }));
  const knownPacking = new Set([...standardPacking, ...contextPacking].map(({ id }) => id));
  const commonPacking = mergePackingCategory(standardPacking, notes.packing);
  const destinationPacking = mergePackingCategory(contextPacking, notes.packing);
  const personalPacking = notes.packing.filter(
    (item) =>
      !knownPacking.has(item.id) &&
      !item.id.startsWith('standard:') &&
      !item.id.startsWith('context:'),
  );
  function changePacked(item: PackingItem, packed: boolean) {
    saveNotes((previous) => ({
      ...previous,
      packing: updatePackingItem(previous.packing, item, packed),
    }));
  }
  async function saveStay(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = { name: stay.name.trim(), address: stay.address.trim() };
    if (!stayCoordinates && value.name && value.address) {
      const matches = stayResults.filter(
        (result) => result.name.trim() === value.name && result.address.trim() === value.address,
      );
      if (matches.length === 1) {
        chooseStayLocation(matches[0]);
        return;
      }
    }
    const location = stayCoordinates;
    await saveNotes(
      (current) => ({
        ...current,
        stay: value,
        stayLocation: location,
      }),
      location ? '住宿与地图位置已保存' : '已保存住宿文字，选择搜索结果即可在地图定位。',
    );
  }
  async function addPackingItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const label = packingInput.trim();
    if (!label) return;
    const item = { id: 'personal:' + crypto.randomUUID(), label, packed: false };
    if (await saveNotes((current) => ({ ...current, packing: [...current.packing, item] })))
      setPackingInput('');
  }
  const [startDate, endDate] = [trip.planningInput.startDate, trip.planningInput.endDate];
  const shareText = [
    trip.title,
    [cityName, [...new Set([startDate, endDate].filter(Boolean))].join(' 至 ')]
      .filter(Boolean)
      .join(' · '),
    ...days.flatMap((day, index) => [
      '',
      `第 ${index + 1} 天 · ${day.date}`,
      ...(day.stops.length
        ? day.stops.map(({ startTime, place }) => `${startTime} ${place?.name ?? '景点资料不可用'}`)
        : ['自由安排']),
    ]),
  ].join('\n');

  async function copyTrip() {
    try {
      await navigator.clipboard.writeText(shareText);
      setFeedback('已复制行程');
    } catch {
      shareField.current?.focus();
      shareField.current?.select();
      setFeedback('请复制已选中的行程文字。');
    }
  }

  return (
    <aside
      id="trip-map-tools"
      className="trip-detail-tools"
      onKeyDown={(event) => {
        if (active && event.key === 'Escape') {
          event.preventDefault();
          closePanel();
        }
      }}
    >
      <nav className="trip-tools-rail" aria-label="行程工具">
        {tools.map((tool) => (
          <button
            key={tool.id}
            type="button"
            ref={(element) => {
              if (element) buttons.current.set(tool.id, element);
              else buttons.current.delete(tool.id);
            }}
            aria-expanded={active === tool.id}
            aria-controls={active === tool.id ? panelId : undefined}
            onClick={() => {
              if (active === tool.id) closePanel();
              else {
                setActive(tool.id);
                setFeedback('');
              }
            }}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d={tool.icon} />
            </svg>
            {tool.label}
          </button>
        ))}
      </nav>
      {active && (
        <section
          key={active}
          className="trip-tools-panel"
          id={panelId}
          aria-labelledby={`${panelId}-title`}
        >
          <header className="trip-tools-heading">
            <h2 id={`${panelId}-title`}>{tools.find((tool) => tool.id === active)?.title}</h2>
            <button type="button" aria-label="关闭工具面板" onClick={closePanel}>
              ×
            </button>
          </header>
          {active === 'stay' && (
            <form className="trip-tools-form" onSubmit={(event) => void saveStay(event)}>
              <label>
                酒店或住宿名称
                <input
                  maxLength={100}
                  value={stay.name}
                  onChange={(event) => {
                    const name = event.target.value;
                    setStay({ ...stay, name });
                    setStayQuery(name || stay.address);
                    setStayCoordinates(null);
                    onStayLocationChange(null);
                  }}
                />
              </label>
              <label>
                住宿地址
                <input
                  maxLength={200}
                  value={stay.address}
                  onChange={(event) => {
                    const address = event.target.value;
                    setStay({ ...stay, address });
                    setStayQuery(address || stay.name);
                    setStayCoordinates(null);
                    onStayLocationChange(null);
                  }}
                />
              </label>
              {staySearching && (
                <p className="trip-tool-note" role="status">
                  正在搜索住宿位置…
                </p>
              )}
              {stayResults.length > 0 && (
                <ul className="trip-tool-list trip-stay-results" aria-label="住宿搜索结果">
                  {stayResults.slice(0, 5).map((result) => (
                    <li key={result.poiId}>
                      <button type="button" onClick={() => chooseStayLocation(result)}>
                        <strong>{result.name}</strong>
                        <small>{result.address}</small>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {stayCoordinates && (
                <div className="trip-stay-actions">
                  <button
                    type="button"
                    onClick={() => {
                      onLocateStay();
                      closePanel();
                    }}
                  >
                    在地图上查看
                  </button>
                  <a
                    className="trip-tool-route-link"
                    href={
                      navigationUrl(
                        {
                          id: stayCoordinates.poiId,
                          name: stayCoordinates.name,
                          address: stayCoordinates.address,
                          coordinates: {
                            longitude: stayCoordinates.longitude,
                            latitude: stayCoordinates.latitude,
                            coordinateSystem: 'GCJ-02',
                          },
                        } as Place,
                        transportMode,
                      ) ?? undefined
                    }
                    target="_blank"
                    rel="noreferrer"
                  >
                    导航到酒店 ↗
                  </a>
                </div>
              )}
              <button type="submit" className="workspace-primary" disabled={savingNotes}>
                {savingNotes ? '保存中…' : '保存住宿'}
              </button>
              <p className="trip-tool-note">
                选择搜索结果后会将住宿标记在地图上，并可打开高德导航。
              </p>
            </form>
          )}
          {active === 'traffic' && (
            <div className="trip-tools-form">
              <p className="trip-tool-note">{trafficScope}</p>
              <p className="trip-tool-total">{trafficSummary}</p>
              {modePicker}
              {trafficLegs.length > 0 && (
                <ul className="trip-tool-list">
                  {trafficLegs.map(({ id, label, duration, lines, details, navigation }) => (
                    <li key={id}>
                      <button
                        type="button"
                        className="trip-tool-leg"
                        onClick={() => {
                          onSelectLeg(id);
                          closePanel();
                        }}
                      >
                        <span>{label}</span>
                        <small>{duration}</small>
                      </button>
                      {lines && <p className="trip-tool-line-names">{lines}</p>}
                      {details}
                      {navigation && (
                        <a
                          className="trip-tool-route-link"
                          href={navigation}
                          target="_blank"
                          rel="noreferrer"
                        >
                          在高德查看{transportMode === 'transit' ? '公交' : ''}路线 ↗
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {active === 'guide' && (
            <div className="trip-tools-form">
              <a
                className="trip-tool-link"
                href={guideUrl(`${cityName ?? '国内'}旅行攻略`)}
                target="_blank"
                rel="noreferrer"
              >
                {cityName ? `${cityName}旅行攻略` : '旅行攻略'} <span aria-hidden="true">↗</span>
              </a>
              {guidePlace && (
                <a
                  className="trip-tool-link"
                  href={guideUrl(`${guidePlace}游玩攻略`)}
                  target="_blank"
                  rel="noreferrer"
                >
                  {guidePlace}游玩攻略 <span aria-hidden="true">↗</span>
                </a>
              )}
              <p className="trip-tool-note">在小红书打开搜索结果。</p>
            </div>
          )}
          {active === 'share' && (
            <div className="trip-tools-form">
              <label>
                可复制的已保存行程
                <textarea ref={shareField} readOnly rows={7} value={shareText} />
              </label>
              <button type="button" className="workspace-primary" onClick={() => void copyTrip()}>
                复制行程
              </button>
            </div>
          )}
          {active === 'packing' && (
            <div className="trip-tools-form">
              <h3 className="trip-packing-section-title">常规行李</h3>
              <PackingList items={commonPacking} onChange={changePacked} />
              <h3 className="trip-packing-section-title">目的地与时节建议</h3>
              <PackingList
                items={destinationPacking}
                onChange={changePacked}
                reasons={
                  new Map(suggestedPacking.map((item) => ['context:' + item.id, item.reason]))
                }
              />
              <h3 className="trip-packing-section-title">个性行李</h3>
              <form className="trip-packing-add" onSubmit={(event) => void addPackingItem(event)}>
                <input
                  aria-label="行李物品"
                  placeholder="添加物品"
                  maxLength={100}
                  value={packingInput}
                  onChange={(event) => setPackingInput(event.target.value)}
                />
                <button type="submit" disabled={!packingInput.trim()}>
                  添加
                </button>
              </form>
              <PackingList
                items={personalPacking}
                onChange={changePacked}
                onRemove={(item) => {
                  saveNotes((current) => ({
                    ...current,
                    packing: current.packing.filter((entry) => entry.id !== item.id),
                  }));
                }}
              />
            </div>
          )}
          {active === 'departure' && <div className="trip-tools-form">{preparation}</div>}
          {feedback && (
            <p className="trip-tools-feedback" role="status">
              {feedback}
            </p>
          )}
        </section>
      )}
    </aside>
  );
}
