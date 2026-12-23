import { useEffect, useRef, useState } from 'react';
import type { PublicUser, Theme, TravelPreferences } from '@travel/shared';
import type { ApiClient } from '../../lib/api-client';
import { createProfileApi, profileErrorMessage } from '../../lib/profile-client';
import { APP_NAME } from '../trip-create/branding';
import { TravelIcon } from './travel-icons';
import { defaultPreferences, paceLabels, themeLabels, transportLabels } from './travel-preferences';
import { clearOnboardingDraft, readOnboardingDraft, saveOnboardingDraft } from './onboarding-draft';
import beijingCover from '../../assets/beijing-cover.jpg';
import hangzhouCover from '../../assets/hangzhou-cover.jpg';
import './preference-onboarding.css';

const themes: { id: Theme; caption: string; tag: string }[] = [
  { id: 'history', caption: '古建筑、博物馆、名人故居', tag: 'CULTURE' },
  { id: 'nature', caption: '山林、湖泊、城市公园', tag: 'NATURE' },
  { id: 'landmark', caption: '标志性建筑、广场、观景台', tag: 'CITY' },
  { id: 'art', caption: '美术馆、画廊、设计展', tag: 'ARTS' },
  { id: 'family', caption: '动物园、科技馆、游乐园', tag: 'TOGETHER' },
  { id: 'local', caption: '老街、早市、小吃摊', tag: 'LOCAL' },
];
const paces: { id: TravelPreferences['pace']; caption: string; detail: string }[] = [
  {
    id: 'relaxed',
    caption: '每天少去几站',
    detail: '每个景点多逛一会儿，途中留足休息时间。',
  },
  { id: 'standard', caption: '游览和休息兼顾', detail: '景点之间留出短暂的休息时间。' },
  {
    id: 'intensive',
    caption: '每天多逛几站',
    detail: '行程更紧凑，景点之间的休息时间更短。',
  },
];
const transports: { id: TravelPreferences['transportMode']; caption: string; detail: string }[] = [
  { id: 'transit', caption: '坐公交或地铁', detail: '查看换乘路线和预计用时。' },
  { id: 'walking', caption: '步行前往下一站', detail: '适合景点集中、距离较近的行程。' },
  { id: 'driving', caption: '开车前往景点', detail: '按驾车路线估算路上用时。' },
];
const guideStops = [
  ['landmark', '规划路线', '在「行程」里点「新建行程」，选择城市、日期和景点。'],
  ['walking', '调整行程', '选中日期，添加景点或活动。右上角菜单可管理车票和行李。'],
  ['local', '查找附近的地点', '在「旅行助手」里定位，查找附近的景点、美食和住宿。'],
  ['art', '记录足迹', '在「足迹」里点「写回忆」，为去过的地点添加照片和文字。'],
] as const;
const steps = ['旅行兴趣', '旅行节奏', '出行方式'];
const titles = ['想逛哪些地方？', '喜欢哪种旅行节奏？', '景点之间怎么走？'];
const descriptions = [
  '推荐景点时会参考你选的主题。',
  '旅行节奏会影响每天的景点数量和休息时间。',
  '规划路线时会按所选方式估算交通时间。',
];

export default function PreferenceOnboarding({
  user,
  client,
  onComplete,
  onSignOut,
}: {
  user: PublicUser;
  client: ApiClient;
  onComplete: (updated: PublicUser) => void;
  onSignOut: () => Promise<void>;
}) {
  const [initialDraft] = useState(() => {
    try {
      return readOnboardingDraft(sessionStorage, user);
    } catch {
      return { step: 0, preferences: defaultPreferences(user.travelPreferences) };
    }
  });
  const [step, setStep] = useState(initialDraft.step);
  const [guide, setGuide] = useState(!initialDraft.guideSeen);
  const [preferences, setPreferences] = useState(initialDraft.preferences);
  const [saving, setSaving] = useState(false);
  const [skipping, setSkipping] = useState(false);
  const [error, setError] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const submitting = useRef(false);
  const selected = preferences.themes;

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [step, guide]);
  useEffect(() => {
    try {
      saveOnboardingDraft(sessionStorage, user.id, { step, preferences, guideSeen: !guide });
    } catch {
      /* 浏览器可能禁用 sessionStorage；仍保留当前页面内的选择。 */
    }
  }, [user.id, step, preferences, guide]);

  function go(next: number) {
    setStep(next);
    setError('');
  }
  function toggleTheme(theme: Theme) {
    setPreferences((current) => ({
      ...current,
      themes: current.themes.includes(theme)
        ? current.themes.filter((value) => value !== theme)
        : [...current.themes, theme],
    }));
  }
  async function finish(skip = false) {
    if (submitting.current) return;
    submitting.current = true;
    setSaving(true);
    setSkipping(skip);
    setError('');
    try {
      const updated = await createProfileApi(client).update({
        onboardingCompleted: true,
        // 跳过不覆盖账号已有偏好，也不提交尚未确认的选择。
        ...(skip ? {} : { travelPreferences: preferences }),
      });
      try {
        clearOnboardingDraft(sessionStorage, user.id);
      } catch {
        /* 登录资料仍正常更新。 */
      }
      onComplete(updated);
    } catch (failure) {
      setError(profileErrorMessage(failure));
    } finally {
      submitting.current = false;
      setSaving(false);
      setSkipping(false);
    }
  }

  return (
    <main className="preference-onboarding" data-guide={guide}>
      <aside className="onboarding-story" aria-label="欢迎开始旅行">
        <img
          className={`onboarding-scene ${step === 1 ? '' : 'is-visible'}`}
          src={beijingCover}
          alt="暮色中的北京故宫与城市天际线"
        />
        <img
          className={`onboarding-scene ${step === 1 ? 'is-visible' : ''}`}
          src={hangzhouCover}
          alt="杭州西湖的湖光山色"
        />
        <div className="onboarding-story-shade" />
        <div className="onboarding-brand">
          <span className="onboarding-brand-mark" aria-hidden="true">
            行
          </span>
          <strong>{APP_NAME}</strong>
          <span>旅行规划助手</span>
        </div>
        <div className="onboarding-story-copy">
          <span className="onboarding-small-title">旅行偏好</span>
          <h1>
            想去哪儿，
            <br />
            怎么逛？
          </h1>
          <p>
            选择感兴趣的地点、旅行节奏和出行方式。
            <br />
            新建行程时可单独调整。
          </p>
          <div className="onboarding-story-rule" />
          <span className="onboarding-story-caption">
            {step === 1 ? '杭州 · 西湖' : '北京 · 故宫'}
          </span>
        </div>
        <div className="onboarding-story-bottom">
          <span>随时可在「我的」修改偏好</span>
          <span aria-hidden="true">{step === 1 ? '30° N · 120° E' : '40° N · 116° E'}</span>
        </div>
      </aside>

      <section className="onboarding-panel" aria-label="首次旅行偏好设置">
        <header className="onboarding-topbar">
          <span>你好，{user.displayName || '旅行者'}</span>
          <button type="button" disabled={saving} onClick={() => void finish(true)}>
            {skipping ? '正在跳过…' : '跳过设置'}
            <span aria-hidden="true">↗</span>
          </button>
        </header>
        <div className="onboarding-content">
          {guide ? (
            <section className="welcome-guide" aria-label="新手引导">
              <h2 tabIndex={-1} ref={heading}>
                {APP_NAME}使用指南
              </h2>
              <ol>
                {guideStops.map(([icon, title, body]) => (
                  <li key={icon}>
                    <span>
                      <TravelIcon name={icon} />
                    </span>
                    <div>
                      <h3>{title}</h3>
                      <p>{body}</p>
                    </div>
                  </li>
                ))}
              </ol>
              <button
                type="button"
                className="onboarding-next"
                disabled={saving}
                onClick={() => {
                  setError('');
                  setGuide(false);
                }}
              >
                设置旅行偏好<span aria-hidden="true">→</span>
              </button>
              <p>新行程会沿用你的偏好。可在「我的」中修改。</p>
            </section>
          ) : (
            <>
              <ol className="onboarding-progress" aria-label="设置进度">
                {steps.map((label, i) => (
                  <li
                    key={label}
                    className={i <= step ? 'is-reached' : ''}
                    aria-current={i === step ? 'step' : undefined}
                  >
                    <span>{i < step ? '✓' : `0${i + 1}`}</span>
                    <span>{label}</span>
                  </li>
                ))}
              </ol>
              <div className="onboarding-heading" key={step}>
                <span className="onboarding-section-label">
                  YOUR TRAVEL PROFILE <span>0{step + 1} / 03</span>
                </span>
                <h2 ref={heading} tabIndex={-1}>
                  {titles[step]}
                </h2>
                <p>{descriptions[step]}</p>
              </div>

              <fieldset className="onboarding-choices" disabled={saving}>
                <legend className="onboarding-sr-only">
                  {steps[step]}
                  {step === 0 ? '，可多选' : '，单选'}
                </legend>
                {step === 0 ? (
                  <>
                    <div className="onboarding-choice-hint">
                      <span>可多选，也可留空</span>
                      <span role="status" aria-live="polite">
                        已选 {selected.length} 项
                      </span>
                    </div>
                    <div className="onboarding-theme-grid">
                      {themes.map(({ id, caption, tag }, i) => (
                        <label
                          key={id}
                          className={`onboarding-theme onboarding-theme--${id} ${selected.includes(id) ? 'is-selected' : ''}`}
                        >
                          <input
                            type="checkbox"
                            checked={selected.includes(id)}
                            onChange={() => toggleTheme(id)}
                          />
                          <span className="onboarding-theme-top">
                            <span>
                              {`0${i + 1}`} / {tag}
                            </span>
                            <span className="onboarding-check" aria-hidden="true">
                              {selected.includes(id) ? '✓' : ''}
                            </span>
                          </span>
                          <span className="onboarding-theme-art">
                            <TravelIcon name={id} />
                          </span>
                          <span className="onboarding-theme-name">{themeLabels[id]}</span>
                          <span className="onboarding-theme-caption">{caption}</span>
                        </label>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="onboarding-option-list">
                    {(step === 1 ? paces : transports).map(({ id, caption, detail }, i) => {
                      const checked =
                        step === 1 ? preferences.pace === id : preferences.transportMode === id;
                      return (
                        <label
                          key={id}
                          className={`onboarding-option ${checked ? 'is-selected' : ''}`}
                        >
                          <input
                            type="radio"
                            name={step === 1 ? 'pace' : 'transport'}
                            value={id}
                            checked={checked}
                            onChange={() =>
                              setPreferences((current) =>
                                step === 1
                                  ? { ...current, pace: id as TravelPreferences['pace'] }
                                  : {
                                      ...current,
                                      transportMode: id as TravelPreferences['transportMode'],
                                    },
                              )
                            }
                          />
                          <span className="onboarding-option-art">
                            <TravelIcon name={id} />
                          </span>
                          <span className="onboarding-option-text">
                            <span className="onboarding-option-title">
                              {step === 1
                                ? paceLabels[id as keyof typeof paceLabels]
                                : transportLabels[id as keyof typeof transportLabels]}
                              <span>{`0${i + 1}`}</span>
                            </span>
                            <strong>{caption}</strong>
                            <span>{detail}</span>
                          </span>
                          <span className="onboarding-radio" aria-hidden="true" />
                        </label>
                      );
                    })}
                  </div>
                )}
              </fieldset>

              <div className="onboarding-summary" aria-label="当前偏好摘要">
                <span className="onboarding-summary-label">当前偏好</span>
                <p>
                  {selected.length ? selected.map((id) => themeLabels[id]).join(' · ') : '不限主题'}
                  <span>
                    {paceLabels[preferences.pace]}
                    <i aria-hidden="true">/</i>
                    {transportLabels[preferences.transportMode]}
                  </span>
                </p>
              </div>
            </>
          )}
          {error && (
            <p className="onboarding-error" role="alert">
              {error} 当前选择已保留，可以重试。
            </p>
          )}
          {!guide && (
            <footer className="onboarding-footer">
              <div>
                <span className="onboarding-footer-note">新行程默认使用这些偏好</span>
              </div>
              <div className="onboarding-actions">
                {step > 0 && (
                  <button
                    className="onboarding-back"
                    type="button"
                    disabled={saving}
                    onClick={() => go(step - 1)}
                  >
                    上一步
                  </button>
                )}
                <button
                  className="onboarding-next"
                  type="button"
                  disabled={saving}
                  onClick={() => (step < 2 ? go(step + 1) : void finish())}
                >
                  {saving ? '正在保存…' : step === 2 ? '保存偏好' : '下一步'}
                  <span aria-hidden="true">→</span>
                </button>
              </div>
            </footer>
          )}
          <button
            className="onboarding-switch-account"
            type="button"
            disabled={saving}
            onClick={() => void onSignOut()}
          >
            退出当前账号
          </button>
        </div>
      </section>
    </main>
  );
}
