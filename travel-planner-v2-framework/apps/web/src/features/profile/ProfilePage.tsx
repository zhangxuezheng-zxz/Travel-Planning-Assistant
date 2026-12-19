import { preferredFont } from '../../lib/device-preferences';
import { useAccount, refreshReminders } from '../shell/account-settings';
import { useEffect, useState } from 'react';
import type { PublicUser } from '@travel/shared';
import type { ApiClient } from '../../lib/api-client';
import { createProfileApi, MAX_DISPLAY_NAME, profileErrorMessage } from '../../lib/profile-client';
import './profile.css';
import { RowLabel, UsageHelp } from './ProfileSections';
import './auth.css';
import ProfileFields from './ProfileFields';
import AccountSecurity from './AccountSecurity';
import { defaultPreferences } from './travel-preferences';

export interface ProfilePageProps {
  /** 登录时得到的用户，用作首屏内容，避免白屏等待。 */
  user: PublicUser;
  client: ApiClient;
  onSignOut: () => void;
  onAccountDeleted: (message: string) => void;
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
export default function ProfilePage({
  user,
  client,
  onSignOut,
  onAccountDeleted,
  onUpdated,
}: ProfilePageProps) {
  const [securityOpen, setSecurityOpen] = useState(false);
  const [current, setCurrent] = useState<PublicUser>(user);
  const [displayName, setDisplayName] = useState(user.displayName ?? '');
  const [preferences, setPreferences] = useState(() => defaultPreferences(user.travelPreferences));
  const [counts, setCounts] = useState<Counts>({ trips: null, footprints: null });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [fontSize, setFontSize] = useState(preferredFont);
  const account = useAccount();
  const settings = account?.settings;
  const disabled = !settings || account?.saving;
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
        if (JSON.stringify(user.travelPreferences) !== JSON.stringify(fresh.travelPreferences))
          onUpdated(fresh);
        setDisplayName(fresh.displayName ?? '');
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
        travelPreferences: preferences,
      });
      setCurrent(updated);
      setDisplayName(updated.displayName ?? '');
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
        onAccountDeleted={onAccountDeleted}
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
    <section className="sub-page me-page" aria-label="我的">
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
            </div>
            <button
              type="button"
              className="profile-edit"
              aria-expanded={editing}
              disabled={saving}
              onClick={() => {
                setEditing(true);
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
          </div>

          {editing && (
            <form
              className="settings-card profile-form profile-form-compact profile-form-editing profile-form-preferences"
              onSubmit={(event) => void save(event)}
            >
              <div className="profile-form-header">
                <h3>编辑资料</h3>
                <div className="profile-form-header-actions">
                  <button type="button" disabled={saving} onClick={cancelEditing}>
                    取消
                  </button>
                  <button type="submit" disabled={saving}>
                    {saving ? '保存中…' : '保存'}
                  </button>
                </div>
              </div>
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
              <ProfileFields
                preferences={preferences}
                setPreferences={setPreferences}
                disabled={saving}
              />
            </form>
          )}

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
            {account?.error && (
              <p role="alert">
                {account.error}{' '}
                <button type="button" onClick={refreshReminders}>
                  重试
                </button>
              </p>
            )}
            <details className="me-options">
              <summary>
                <RowLabel icon="bell">
                  消息通知
                  {account?.emailBlocked && (
                    <i className="setting-dot" aria-label="邮件提醒不可用" role="img" />
                  )}
                </RowLabel>
              </summary>
              {(
                [
                  ['save', '行程保存提示'],
                  ['timed', '定时出行提醒'],
                  ['email', '邮件提醒'],
                ] as const
              ).map(([kind, label]) => (
                <label className="me-row" key={kind}>
                  <span>
                    {label}
                    {kind === 'email' && account?.emailBlocked && (
                      <i className="setting-dot" aria-hidden="true" />
                    )}
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    disabled={
                      disabled ||
                      (kind === 'email' &&
                        !settings?.email &&
                        (!settings?.emailReady || !settings.timed))
                    }
                    checked={account?.pending?.[kind] ?? !!settings?.[kind]}
                    onChange={(e) => void account?.change(kind, e.target.checked)}
                  />
                </label>
              ))}
              <p>定时提醒用于购票、值机和出发。未装好的行李始终用小红点提示。</p>
              <p>
                {!settings
                  ? '正在读取设置…'
                  : !settings.emailConfigured
                    ? '本站未配置邮件服务。关闭网页后如需提醒，请将提醒导入系统日历。'
                    : !settings.emailReady
                      ? '验证邮箱后可开启邮件提醒。'
                      : !settings.timed
                        ? '定时出行提醒已关闭，邮件暂停发送。'
                        : '开启邮件提醒后，即使网页关闭，提醒标题也会发送至你的已验证邮箱。'}
              </p>
            </details>
            <details className="me-options">
              <summary>
                <RowLabel icon="lock">
                  授权与隐私
                  {account?.locationBlocked && (
                    <i className="setting-dot" aria-label="定位权限需要处理" role="img" />
                  )}
                </RowLabel>
              </summary>
              {(['location', 'media'] as const).map((kind) => (
                <label className="me-row" key={kind}>
                  <span>
                    {kind === 'location' ? '自动定位' : '照片与视频'}
                    {kind === 'location' && account?.locationBlocked && (
                      <i className="setting-dot" aria-hidden="true" />
                    )}
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    disabled={disabled}
                    checked={account?.pending?.[kind] ?? !!settings?.[kind]}
                    onChange={(e) => void account?.change(kind, e.target.checked)}
                  />
                </label>
              ))}
              <p>
                自动定位用于首页附近推荐、新建行程和写回忆。关闭后仍可手动定位，浏览器权限请在设备上管理。
              </p>
              {account?.denied && <p>此浏览器已禁止定位，请在网站权限中允许使用位置。</p>}
              <p>仅上传你手动选择的文件。关闭后会阻止新上传，已保存的内容会保留。</p>
            </details>
          </section>
          <section className="me-group">
            <h3>帮助与反馈</h3>
            <a
              className="me-row"
              target="_blank"
              rel="noreferrer"
              href="https://github.com/zhangxuezheng-zxz/Travel-Planning-Assistant/issues/new"
            >
              <RowLabel icon="message">意见反馈</RowLabel>
              <small>GitHub ↗</small>
            </a>
            <UsageHelp />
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
