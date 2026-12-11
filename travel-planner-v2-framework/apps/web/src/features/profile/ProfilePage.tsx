import {
  preferredFont,
  permission,
  setPermission,
  type Capability,
} from '../../lib/device-preferences';
import { useEffect, useState } from 'react';
import type { PublicUser } from '@travel/shared';
import type { ApiClient } from '../../lib/api-client';
import { createProfileApi, MAX_DISPLAY_NAME, profileErrorMessage } from '../../lib/profile-client';
import './profile.css';
import { RowLabel, Favorites } from './ProfileSections';
import './auth.css';
import ProfileFields from './ProfileFields';
import AccountSecurity from './AccountSecurity';
import { defaultPreferences, transportLabels } from './travel-preferences';

export interface ProfilePageProps {
  /** 登录时得到的用户，用作首屏内容，避免白屏等待。 */
  user: PublicUser;
  client: ApiClient;
  onSignOut: () => void;
  /** 保存成功后回传最新用户，让上层（登录态）同步。 */
  onUpdated: (user: PublicUser) => void;
}

interface Counts {
  trips: number | null;
  footprints: number | null;
}

/**
 * 「我的」页：V1 的版式 + 统一客户端的真实数据。
 *
 * 端到端验证的是这条链路：登录态 → `ApiClient` 注入 token → `GET /api/users/me`
 * → 页面渲染 → 改名 `PATCH /api/users/me` → 上层登录态同步。
 */
export default function ProfilePage({ user, client, onSignOut, onUpdated }: ProfilePageProps) {
  const [securityOpen, setSecurityOpen] = useState(false);
  const [current, setCurrent] = useState<PublicUser>(user);
  const [displayName, setDisplayName] = useState(user.displayName ?? '');
  const [bio, setBio] = useState(user.bio ?? '');
  const [homeCity, setHomeCity] = useState(user.homeCity ?? '');
  const [preferences, setPreferences] = useState(() => defaultPreferences(user.travelPreferences));
  const [counts, setCounts] = useState<Counts>({ trips: null, footprints: null });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<'profile' | 'preferences' | false>(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const favoritesKey = `travel:favorites:${user.id}`;
  const [favorites, setFavorites] = useState<string[]>(() => {
    try {
      const value: unknown = JSON.parse(localStorage.getItem(favoritesKey) || '[]');
      return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
    } catch {
      return [];
    }
  });
  const notificationKey = `travel:save-notifications:${user.id}`;
  const [notifications, setNotifications] = useState(
    () => localStorage.getItem(notificationKey) === 'on',
  );
  const [fontSize, setFontSize] = useState(preferredFont);
  const [privacyVersion, refreshPrivacy] = useState(0);
  const timedKey = `travel:timed-reminders:${user.id}`;
  const [timed, setTimed] = useState(() => localStorage.getItem(timedKey) === 'on');
  function toggleAccess(kind: Capability, allowed: boolean) {
    if (kind === 'location' && allowed) {
      if (!navigator.geolocation) {
        setError('此浏览器不支持定位。');
        return;
      }
      navigator.geolocation.getCurrentPosition(
        () => {
          setPermission(kind, true);
          refreshPrivacy((v) => v + 1);
        },
        () => setError('定位未开启。请检查浏览器的位置权限后再试。'),
        { timeout: 10000 },
      );
      return;
    }
    setPermission(kind, allowed);
    refreshPrivacy((v) => v + 1);
  }
  const [theme, setTheme] = useState(() => localStorage.getItem('wander-theme') || 'green');

  useEffect(() => {
    try {
      localStorage.setItem('wander-font-size', String(fontSize));
    } catch {
      /* 忽略存储失败 */
    }
    document.documentElement.style.setProperty('--text-body', `${fontSize}px`);
  }, [fontSize]);

  useEffect(() => {
    try {
      localStorage.setItem('wander-theme', theme);
    } catch {
      /* 忽略存储失败 */
    }
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    let active = true;
    createProfileApi(client)
      .getMe()
      .then((fresh) => {
        if (!active) return;
        setCurrent(fresh);
        setDisplayName(fresh.displayName ?? '');
        setBio(fresh.bio ?? '');
        setHomeCity(fresh.homeCity ?? '');
        setPreferences(defaultPreferences(fresh.travelPreferences));
      })
      .catch((failure: unknown) => {
        if (active) setError(profileErrorMessage(failure));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [client]);

  // 统计只是锦上添花：任一接口失败都退回「—」，不影响资料本身可用。
  useEffect(() => {
    let active = true;
    void Promise.allSettled([
      client.request<{ total: number }>('/trips?page=1&pageSize=1'),
      client.request<{ summary: { locationCount: number } }>(
        '/footprints/map?includeLocations=false',
      ),
    ]).then(([trips, footprints]) => {
      if (!active) return;
      setCounts({
        trips: trips.status === 'fulfilled' ? trips.value.total : null,
        footprints:
          footprints.status === 'fulfilled' ? footprints.value.summary.locationCount : null,
      });
    });
    return () => {
      active = false;
    };
  }, [client]);

  function cancelEditing() {
    setDisplayName(current.displayName ?? '');
    setBio(current.bio ?? '');
    setHomeCity(current.homeCity ?? '');
    setPreferences(defaultPreferences(current.travelPreferences));
    setEditing(false);
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving || loading) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const updated = await createProfileApi(client).update({
        displayName: displayName.trim(),
        bio: bio.trim(),
        homeCity: homeCity.trim(),
        travelPreferences: preferences,
      });
      setCurrent(updated);
      setDisplayName(updated.displayName ?? '');
      setBio(updated.bio ?? '');
      setHomeCity(updated.homeCity ?? '');
      setPreferences(defaultPreferences(updated.travelPreferences));
      onUpdated(updated);
      setEditing(false);
      setNotice('个人资料和旅行偏好已保存');
    } catch (failure) {
      setError(profileErrorMessage(failure));
    } finally {
      setSaving(false);
    }
  }

  const initial = (current.displayName ?? current.email).trim().slice(0, 1).toUpperCase();

  if (securityOpen)
    return (
      <AccountSecurity
        user={current}
        client={client}
        onSignOut={onSignOut}
        onBack={() => {
          setSecurityOpen(false);
          requestAnimationFrame(() => document.getElementById('open-security')?.focus());
        }}
      />
    );
  return (
    <section className="sub-page me-page">
      <h1 className="profile-title">我的</h1>

      {error && (
        <p role="alert" className="profile-alert">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="profile-notice">
          {notice}
        </p>
      )}

      {loading ? (
        <p role="status" className="profile-hint">
          正在读取账号信息…
        </p>
      ) : (
        <>
          <div className="profile-card">
            <div className="avatar" aria-hidden="true">
              {initial}
            </div>
            <div>
              <h2>{current.displayName ?? '未设置昵称'}</h2>
              <p>{current.bio || '还没有填写个人简介'}</p>
              {current.homeCity && <p>常住 · {current.homeCity}</p>}
            </div>
            <button
              type="button"
              className="profile-edit"
              disabled={saving}
              onClick={() => {
                setEditing('profile');
                setNotice('');
                setError('');
              }}
            >
              编辑资料
            </button>
          </div>

          <div className="profile-stats">
            <div>
              <strong>{counts.trips ?? '—'}</strong>
              <span>我的行程</span>
            </div>
            <div>
              <strong>{counts.footprints ?? '—'}</strong>
              <span>足迹地点</span>
            </div>
            <div>
              <strong>{favorites.length}</strong>
              <span>收藏数量</span>
            </div>
          </div>

          {editing && (
            <form
              className={`settings-card profile-form profile-form-compact ${editing === 'profile' ? 'profile-form-editing' : 'profile-form-preferences'}`}
              onSubmit={(event) => void save(event)}
            >
              <div className="profile-form-header">
                <h3>{editing === 'profile' ? '编辑资料' : '旅行偏好'}</h3>
                <div className="profile-form-header-actions">
                  <button type="button" disabled={saving} onClick={cancelEditing}>
                    取消
                  </button>
                  <button type="submit" disabled={saving}>
                    {saving ? '保存中…' : '保存'}
                  </button>
                </div>
              </div>
              {editing === 'profile' && (
                <label className="profile-inline-field">
                  昵称
                  <input
                    value={displayName}
                    maxLength={MAX_DISPLAY_NAME}
                    disabled={saving}
                    placeholder="例如：小张"
                    autoFocus
                    onChange={(event) => setDisplayName(event.target.value)}
                  />
                </label>
              )}
              <ProfileFields
                section={editing}
                bio={bio}
                setBio={setBio}
                homeCity={homeCity}
                setHomeCity={setHomeCity}
                preferences={preferences}
                setPreferences={setPreferences}
                disabled={saving}
              />
            </form>
          )}

          <section className="me-group">
            <h3>旅行管理</h3>
            <Favorites
              items={favorites}
              change={(next) => {
                try {
                  localStorage.setItem(favoritesKey, JSON.stringify(next));
                  setFavorites(next);
                } catch {
                  setError('收藏保存失败，请检查浏览器存储。');
                }
              }}
            />
            <button
              className="me-row"
              disabled={!!editing}
              onClick={() => {
                setEditing('preferences');
                setNotice('');
                requestAnimationFrame(() =>
                  document
                    .querySelector('.me-page .profile-form')
                    ?.scrollIntoView({ block: 'center' }),
                );
              }}
            >
              <RowLabel icon="sliders">旅行偏好</RowLabel>
              <small>
                {transportLabels[defaultPreferences(current.travelPreferences).transportMode]} ›
              </small>
            </button>
          </section>
          <section className="me-group">
            <h3>通用设置</h3>
            <label className="me-row">
              <RowLabel icon="font">字体大小</RowLabel>
              <span className="me-font-slider">
                <input
                  aria-label="字体大小"
                  type="range"
                  min="12"
                  max="24"
                  step="1"
                  value={fontSize}
                  onChange={(e) => setFontSize(Number(e.target.value))}
                />
                <output>{fontSize}px</output>
              </span>
            </label>
            <label className="me-row">
              <RowLabel icon="palette">页面主题</RowLabel>
              <select value={theme} onChange={(e) => setTheme(e.target.value)}>
                {Object.entries({
                  green: '自然绿',
                  blue: '湖蓝',
                  orange: '暖橙',
                  pink: '蔷薇粉',
                }).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <details className="me-options">
              <summary>
                <RowLabel icon="bell">消息通知</RowLabel>
              </summary>
              <label className="me-row">
                行程保存提示
                <input
                  type="checkbox"
                  role="switch"
                  checked={notifications}
                  onChange={(e) => {
                    try {
                      localStorage.setItem(notificationKey, e.target.checked ? 'on' : 'off');
                      setNotifications(e.target.checked);
                    } catch {
                      setError('通知设置保存失败。');
                    }
                  }}
                />
              </label>
              <label className="me-row">
                定时出行提醒
                <input
                  type="checkbox"
                  role="switch"
                  checked={timed}
                  onChange={(e) => {
                    localStorage.setItem(timedKey, e.target.checked ? 'on' : 'off');
                    setTimed(e.target.checked);
                    window.dispatchEvent(new Event('travel-reminders-changed'));
                  }}
                />
              </label>
              <p>打开应用时显示最近一小时到期的提醒。出发、购票及值机时间可在每个行程内设置。</p>
            </details>
            <details className="me-options" data-revision={privacyVersion}>
              <summary>
                <RowLabel icon="lock">授权与隐私</RowLabel>
              </summary>
              {(['location', 'media'] as const).map((kind) => (
                <label className="me-row" key={kind}>
                  <span>{kind === 'location' ? '自动定位' : '照片与视频'}</span>
                  <input
                    type="checkbox"
                    role="switch"
                    checked={permission(kind) === 'yes'}
                    onChange={(e) => toggleAccess(kind, e.target.checked)}
                  />
                </label>
              ))}
              <p>
                开启定位后，打开应用会获取当前位置。媒体授权仅用于你手动选择的文件，可随时关闭。
              </p>
            </details>
          </section>
          <section className="me-group">
            <h3>帮助与关于</h3>
            <a
              className="me-row"
              target="_blank"
              rel="noreferrer"
              href="https://github.com/zhangxuezheng-zxz/Travel-Planning-Assistant/issues/new"
            >
              <RowLabel icon="message">意见反馈</RowLabel>
              <small>GitHub ↗</small>
            </a>
            <details>
              <summary>
                <RowLabel icon="help">使用帮助</RowLabel>
              </summary>
              <p>
                在首页可按景点、美食或住宿筛选附近地点，点地图标记查看地址和距离。定位不可用时可手动选城。
              </p>
              <p>
                在「行程」选择目的地、往返日期、节奏和景点。生成后点每天标题旁的加号添加地点，点「调整」更换日期或顺序，最后保存。需要离开应用后提醒时，在行程内导出提醒并导入系统日历。
              </p>
              <p>
                在「足迹」选择到访地点，写下回忆并添加照片或视频。在「我的收藏」点加号保存想去的地点，点地点右上角的
                × 即可删除。
              </p>
            </details>
            <details>
              <summary>
                <RowLabel icon="info">关于随心行</RowLabel>
              </summary>
              <p>随心行帮助你探索附近地点、规划每日路线，并用回忆手帐记录旅途。</p>
            </details>
          </section>
          <section className="me-group">
            <h3>账号</h3>
            <button id="open-security" className="me-row" onClick={() => setSecurityOpen(true)}>
              <RowLabel icon="lock">账号安全</RowLabel>
              <span aria-hidden="true">›</span>
            </button>
            <button className="me-row" onClick={onSignOut}>
              <RowLabel icon="exit">退出登录</RowLabel>
            </button>
          </section>
        </>
      )}
    </section>
  );
}
