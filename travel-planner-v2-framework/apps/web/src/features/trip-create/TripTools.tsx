import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { BPlaces, Trip, TripStay } from '@travel/shared';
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
    id: 'footprint',
    label: '足迹',
    title: '关联到足迹',
    icon: 'M12 21s-6-5.4-6-10a6 6 0 1 1 12 0c0 4.6-6 10-6 10Zm0-8a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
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
    title: '出发',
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
interface TrafficLeg {
  id: string;
  mode: BPlaces.RouteMode;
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
  packingPanel,
  stayPanel,
  transportPanel,
  stays,
  onSelectLeg,
  preparation,
  footprintPanel,
  openRequest,
}: {
  trip: Trip;
  preparation?: ReactNode;
  footprintPanel?: ReactNode;
  openRequest?: { id: 'stay' | 'packing'; version: number };
  cityName?: string;
  packingPanel: ReactNode;
  stayPanel: ReactNode;
  transportPanel: ReactNode;
  stays: TripStay[];
  guidePlace?: string;
  days: SharedDay[];
  trafficScope: string;
  trafficSummary: string;
  trafficLegs: TrafficLeg[];
  onSelectLeg: (id: string) => void;
}) {
  const panelId = useId();
  const buttons = useRef(new Map<ToolId, HTMLButtonElement>());
  const shareField = useRef<HTMLTextAreaElement>(null);
  const [active, setActive] = useState<ToolId | null>(openRequest?.id ?? null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!openRequest) return;
    setActive(openRequest.id);
    const timer = window.requestAnimationFrame(() =>
      heading.current?.focus({ preventScroll: true }),
    );
    return () => window.cancelAnimationFrame(timer);
  }, [openRequest]);
  const [feedback, setFeedback] = useState('');
  const [guideQuery, setGuideQuery] = useState('');
  function closePanel() {
    if (active) buttons.current.get(active)?.focus();
    setActive(null);
    setFeedback('');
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
      ...stays
        .filter(
          (stay) =>
            stay.checkInDate &&
            stay.checkOutDate &&
            stay.checkInDate <= day.date &&
            day.date < stay.checkOutDate,
        )
        .map((stay) => `晚住 ${stay.name} · ${stay.address}`),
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
            <div className="trip-tools-heading-text">
              <h2 id={`${panelId}-title`} ref={heading} tabIndex={-1}>
                {tools.find((tool) => tool.id === active)?.title}
              </h2>
              {active === 'departure' && <span className="trip-tools-caption">出发提醒</span>}
            </div>
            <button type="button" aria-label="关闭工具面板" onClick={closePanel}>
              ×
            </button>
          </header>
          {active === 'stay' && stayPanel}
          {active === 'traffic' && (
            <div>
              {transportPanel}
              <div className="trip-tools-form trip-traffic-panel">
                <div className="trip-traffic-intro">
                  <span className="trip-traffic-scope">{trafficScope}</span>
                  <p className="trip-traffic-summary">{trafficSummary}</p>
                </div>
                {trafficLegs.length > 0 && (
                  <ul className="trip-tool-list">
                    {trafficLegs.map(
                      ({ id, mode, label, duration, lines, details, navigation }) => (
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
                              在高德查看{mode === 'transit' ? '公交' : ''}路线 ↗
                            </a>
                          )}
                        </li>
                      ),
                    )}
                  </ul>
                )}
              </div>
            </div>
          )}
          {active === 'guide' && (
            <div className="trip-tools-form">
              <form
                className="trip-guide-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  const keyword = guideQuery.trim();
                  if (!keyword) return;
                  window.open(guideUrl(keyword), '_blank', 'noopener,noreferrer');
                }}
              >
                <label>
                  想搜什么攻略？
                  <input
                    type="search"
                    value={guideQuery}
                    maxLength={60}
                    placeholder="例如：故宫游玩攻略"
                    onChange={(event) => setGuideQuery(event.target.value)}
                  />
                </label>
                <button type="submit" className="workspace-primary" disabled={!guideQuery.trim()}>
                  去小红书搜索
                </button>
              </form>
              <div className="trip-guide-shortcuts">
                {cityName && (
                  <button type="button" onClick={() => setGuideQuery(`${cityName}旅行攻略`)}>
                    {cityName}旅行攻略
                  </button>
                )}
                {guidePlace && (
                  <button type="button" onClick={() => setGuideQuery(`${guidePlace}游玩攻略`)}>
                    {guidePlace}游玩攻略
                  </button>
                )}
              </div>
              <p className="trip-tool-note">将打开小红书搜索结果页。</p>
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
          {active === 'packing' && packingPanel}
          {active === 'footprint' && footprintPanel}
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
