import { preferredFont } from '../../lib/device-preferences';
import { AccountContext, useAccountSettings } from './account-settings';
import { OPEN_FOOTPRINTS_EVENT } from '../trip-create/trip-footprints';
import { lazy, Suspense, useEffect, useState } from 'react';
import type { PublicUser } from '@travel/shared';
import type { ApiClient } from '../../lib/api-client';
import type { TripEntry } from '../trip-create/host-integration';
import IntroTour, { introTabs, type LocationStatus } from '../tour/IntroTour';
import { TourContext } from '../tour/TourContext';
import { needsTour, rememberTour, type Stage } from '../tour/tour';
import './shell.css';

const FootprintPage = lazy(() => import('../footprints/FootprintPage'));
const HomePage = lazy(() => import('../home/HomePage'));
const ProfilePage = lazy(() => import('../profile/ProfilePage'));
const TripWorkspace = lazy(() => import('../trip-create/TripWorkspace'));

export type ShellTab = 'home' | 'trips' | 'footprints' | 'profile';

/** 与 V1 的四页保持一致：旅行助手 / 行程 / 足迹 / 我的。 */
export const SHELL_TABS: readonly { id: ShellTab; icon: string; label: string }[] = [
  {
    id: 'home',
    icon: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM15.8 8.2l-2.3 5.3-5.3 2.3 2.3-5.3Z',
    label: '旅行助手',
  },
  {
    id: 'trips',
    icon: 'M8 6V4.5A1.5 1.5 0 0 1 9.5 3h5A1.5 1.5 0 0 1 16 4.5V6M5 6h14a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2ZM8 7v13m8-13v13',
    label: '行程',
  },
  {
    id: 'footprints',
    icon: 'M19.5 10c0 5.4-7.5 11-7.5 11s-7.5-5.6-7.5-11a7.5 7.5 0 1 1 15 0ZM14.5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z',
    label: '足迹',
  },
  {
    id: 'profile',
    icon: 'M16 7.5a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2',
    label: '我的',
  },
];

export interface AppShellProps {
  user: PublicUser;
  getAccessToken: () => string | null | Promise<string | null>;
  /** 全站统一客户端，交给各页面复用。 */
  client: ApiClient;
  /** 行程视图的深链接入口（`/trips/new`、`/trips/:id/edit`），由宿主解析 URL 后传入。 */
  entry?: TripEntry;
  onNavigate?: (entry: TripEntry) => void;
  onSignOut: () => void;
  onAccountDeleted: (message: string) => void;
  onUserUpdated: (user: PublicUser) => void;
}

function PageFallback() {
  return (
    <main className="trip-login" role="status">
      正在打开页面…
    </main>
  );
}

export default function AppShell({
  user,
  getAccessToken,
  client,
  entry,
  onNavigate,
  onSignOut,
  onAccountDeleted,
  onUserUpdated,
}: AppShellProps) {
  const [activeTab, setTab] = useState<ShellTab>('trips');
  const [intro, setIntro] = useState<number | null>(() =>
    (!entry || entry.view === 'list') && needsTour(user.id, 'intro') ? 0 : null,
  );
  const [tripPending, setTripPending] = useState(() => needsTour(user.id, 'trip'));
  const [location, setLocation] = useState<LocationStatus>('idle');
  // 通过直达链接打开编辑器或行程时，不让入门引导改变目标页面。
  const guiding = intro !== null && (!entry || entry.view === 'list');
  const tab = guiding ? introTabs[intro] : activeTab;
  function finishIntro(stay: boolean) {
    rememberTour(user.id, 'intro');
    setTab(stay ? tab : 'trips');
    setIntro(null);
  }
  function finishTrip() {
    rememberTour(user.id, 'trip');
    setTripPending(false);
  }
  function replay(stage: Stage) {
    if (stage === 'intro') {
      if (entry && entry.view !== 'list') onNavigate?.({ view: 'list' });
      setIntro(0);
    } else {
      rememberTour(user.id, 'trip', false);
      setTripPending(true);
      setTab('trips');
      if (entry?.view !== 'detail') {
        if (entry && entry.view !== 'list') onNavigate?.({ view: 'list' });
        setMessage('打开已生成的行程，即可重看引导。');
      }
    }
  }

  useEffect(() => {
    try {
      document.documentElement.style.setProperty('--text-body', `${preferredFont()}px`);
      document.documentElement.dataset.theme = localStorage.getItem('wander-theme') || 'green';
    } catch {
      /* Device storage may be unavailable. */
    }
  }, []);
  const [message, setMessage] = useState('');
  const account = useAccountSettings(client, user.id, setMessage);
  const settingsPending = account.locationBlocked || account.emailBlocked;
  const pending =
    account.feed && (account.feed.due.length > 0 || Object.keys(account.feed.packing).length > 0);
  // 行程页关联足迹成功后，“查看足迹”通过窗口事件切换到底部导航的足迹页。
  useEffect(() => {
    const openFootprints = () => setTab('footprints');
    window.addEventListener(OPEN_FOOTPRINTS_EVENT, openFootprints);
    return () => window.removeEventListener(OPEN_FOOTPRINTS_EVENT, openFootprints);
  }, []);
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(''), 3500);
    return () => clearTimeout(timer);
  }, [message]);
  function saved(message: string) {
    if (account.settings?.save) setMessage(message);
  }
  return (
    <AccountContext.Provider value={account}>
      <TourContext.Provider value={{ tripPending: tripPending && !guiding, finishTrip, replay }}>
        <div className="app-shell">
          <div className="app-main">
            <Suspense fallback={<PageFallback />}>
              {tab === 'trips' && (
                <TripWorkspace
                  key={user.id}
                  user={user}
                  getAccessToken={getAccessToken}
                  onSaved={(trip) => saved(`已保存行程「${trip.title}」`)}
                  onDraftSaved={() => saved('行程草稿已保存')}
                  embedded
                  entry={entry}
                  onNavigate={onNavigate}
                  onOpenProfile={() => setTab('profile')}
                  onSignOut={onSignOut}
                />
              )}

              {tab === 'profile' && (
                <ProfilePage
                  onAccountDeleted={onAccountDeleted}
                  user={user}
                  client={client}
                  onSignOut={onSignOut}
                  onUpdated={onUserUpdated}
                />
              )}

              {tab === 'home' && <HomePage client={client} onLocationStatus={setLocation} />}

              {tab === 'footprints' && (
                <FootprintPage client={client} user={user} onProfile={() => setTab('profile')} />
              )}
              {guiding && (
                <IntroTour
                  key={intro}
                  index={intro}
                  location={location}
                  move={setIntro}
                  finish={finishIntro}
                />
              )}
            </Suspense>
          </div>

          {message && !(entry?.view === 'detail' && tripPending) && (
            <div role="status" className="trip-save-notification">
              {message}
            </div>
          )}
          <nav className="bottom-nav" aria-label="主导航">
            {SHELL_TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`nav-item ${tab === item.id ? 'active' : ''}`}
                aria-current={tab === item.id ? 'page' : undefined}
                aria-label={
                  item.id === 'profile' && settingsPending
                    ? '我的，设置需要处理'
                    : item.id === 'trips' && pending
                      ? '行程，有待处理的提醒'
                      : item.label
                }
                title={item.id === 'trips' && pending ? '进入行程查看行李或出发提醒' : item.label}
                onClick={() => {
                  setTab(item.id);
                  if (item.id === 'trips')
                    window.dispatchEvent(new Event('travel-reminders-changed'));
                }}
              >
                <span className="nav-icon" aria-hidden="true">
                  {((item.id === 'trips' && pending) ||
                    (item.id === 'profile' && settingsPending)) && (
                    <i className="nav-packing-dot" />
                  )}
                  <svg
                    width="22"
                    height="22"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.65"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d={item.icon} />
                  </svg>
                </span>
                {item.label}
              </button>
            ))}
          </nav>
        </div>
      </TourContext.Provider>
    </AccountContext.Provider>
  );
}
