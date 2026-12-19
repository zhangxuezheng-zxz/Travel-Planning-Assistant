import { useTripAlerts } from '../shell/account-settings';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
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
    title: '当地交通',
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

/**
 * 小红书的网页搜索页只对电脑 UA 开放，手机浏览器打开会得到“你访问的页面不见了”。
 * 手机端改为唤起 App 搜索；微信内置浏览器不允许唤起外部 App，只能复制关键词去搜。
 */
function guideAppUrl(keyword: string) {
  return `xhsdiscover://search/result?keyword=${encodeURIComponent(keyword)}`;
}

type GuideChannel = 'desktop' | 'mobile' | 'wechat';

function guideChannel(): GuideChannel {
  const userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  if (/MicroMessenger/i.test(userAgent)) return 'wechat';
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(userAgent)) return 'mobile';
  return 'desktop';
}

async function copyKeyword(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const field = document.createElement('textarea');
    field.value = text;
    field.setAttribute('readonly', '');
    field.style.position = 'fixed';
    field.style.opacity = '0';
    document.body.append(field);
    field.select();
    let copied = false;
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    }
    field.remove();
    return copied;
  }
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
  const alerts = useTripAlerts(trip.id);
  function toolReminder(id: ToolId) {
    if (id === 'packing' && alerts.packing > 0) return `还有 ${alerts.packing} 件行李未装好`;
    if (id === 'departure' && alerts.departure) return '有待处理的出发提醒';
    return undefined;
  }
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
  const channel = guideChannel();
  const guideKeyword = guideQuery.trim();

  async function copyGuideKeyword() {
    if (!guideKeyword) return;
    const copied = await copyKeyword(guideKeyword);
    setFeedback(
      copied
        ? `已复制“${guideKeyword}”，打开小红书 App 粘贴搜索即可。`
        : `复制失败，请长按选中“${guideKeyword}”后复制。`,
    );
  }

  function submitGuide(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!guideKeyword) return;
    if (channel === 'wechat') {
      void copyGuideKeyword();
      return;
    }
    if (channel === 'mobile') {
      setFeedback('正在打开小红书…没反应就点“复制关键词”去 App 里搜。');
      window.location.href = guideAppUrl(guideKeyword);
      return;
    }
    window.open(guideUrl(guideKeyword), '_blank', 'noopener,noreferrer');
  }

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
            aria-description={toolReminder(tool.id)}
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
            {toolReminder(tool.id) && <i className="trip-alert-dot" aria-hidden="true" />}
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
            </div>
            <button type="button" aria-label="关闭工具面板" onClick={closePanel}>
              ×
            </button>
          </header>
          {active === 'stay' && stayPanel}
          {active === 'traffic' && (
            <div className="trip-tools-form trip-traffic-panel">
              <div className="trip-traffic-intro">
                <span className="trip-traffic-scope">{trafficScope}</span>
                <p className="trip-traffic-summary">{trafficSummary}</p>
              </div>
              {!trafficLegs.length && <p className="trip-tool-note">当天暂无可显示的当地路线。</p>}
              {trafficLegs.length > 0 && (
                <ul className="trip-tool-list">
                  {trafficLegs.map(({ id, mode, label, duration, lines, details, navigation }) => (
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
                  ))}
                </ul>
              )}
            </div>
          )}
          {active === 'guide' && (
            <div className="trip-tools-form">
              <form className="trip-guide-form" onSubmit={submitGuide}>
                <label>
                  想搜什么攻略？
                  <input
                    type="search"
                    value={guideQuery}
                    maxLength={60}
                    placeholder="例如：故宫游玩攻略"
                    onChange={(event) => {
                      setGuideQuery(event.target.value);
                      setFeedback('');
                    }}
                  />
                </label>
                <div className="trip-guide-actions">
                  <button type="submit" className="workspace-primary" disabled={!guideKeyword}>
                    {channel === 'wechat' ? '复制关键词去小红书' : '去小红书搜索'}
                  </button>
                  {channel === 'mobile' && (
                    <button
                      type="button"
                      className="trip-guide-copy"
                      onClick={() => void copyGuideKeyword()}
                    >
                      复制关键词
                    </button>
                  )}
                </div>
              </form>
              <div className="trip-guide-shortcuts">
                {cityName && (
                  <button
                    type="button"
                    onClick={() => {
                      setGuideQuery(`${cityName}旅行攻略`);
                      setFeedback('');
                    }}
                  >
                    {cityName}旅行攻略
                  </button>
                )}
                {guidePlace && (
                  <button
                    type="button"
                    onClick={() => {
                      setGuideQuery(`${guidePlace}游玩攻略`);
                      setFeedback('');
                    }}
                  >
                    {guidePlace}游玩攻略
                  </button>
                )}
              </div>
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
          {active === 'departure' && (
            <>
              {transportPanel}
              {preparation}
            </>
          )}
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
