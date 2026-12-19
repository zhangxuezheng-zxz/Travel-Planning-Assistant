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
  { id: 'history', caption: '古建、博物馆与岁月的痕迹', tag: 'CULTURE' },
  { id: 'nature', caption: '山野、湖泊与城市里的绿意', tag: 'NATURE' },
  { id: 'landmark', caption: '去亲眼见见城市的代表作', tag: 'CITY' },
  { id: 'art', caption: '美术馆、设计与有趣的展览', tag: 'ARTS' },
  { id: 'family', caption: '适合一家人一起探索的地方', tag: 'TOGETHER' },
  { id: 'local', caption: '街巷、早市与当地人的日常', tag: 'LOCAL' },
];
const paces: { id: TravelPreferences['pace']; caption: string; detail: string }[] = [
  {
    id: 'relaxed',
    caption: '慢一点，也很好',
    detail: '少赶路，多停留。给散步和临时起意留一点空白。',
  },
  { id: 'standard', caption: '刚刚好的充实', detail: '想看的风景与休息都有安排，节奏张弛有度。' },
  {
    id: 'intensive',
    caption: '多看一点世界',
    detail: '愿意早些出发，把一天留给更多值得去的地方。',
  },
];
const transports: { id: TravelPreferences['transportMode']; caption: string; detail: string }[] = [
  { id: 'transit', caption: '跟着城市的脉络走', detail: '优先考虑公交、地铁等公共交通。' },
  { id: 'walking', caption: '用脚步认识一座城', detail: '喜欢近距离探索，慢慢走、细细看。' },
  { id: 'driving', caption: '方向盘在自己手里', detail: '适合自驾出游，行程以驾车方式规划。' },
];
const guideStops = [
  ['landmark', '新建第一份行程', '在「行程」点「＋新建行程」，选城市、日期和景点，生成每日路线。'],
  [
    'walking',
    '安排好每一天',
    '选择日期就能添加景点或活动。打开右上角的工具管理车票和行李，红点提示待办。',
  ],
  ['local', '发现附近的好去处', '在「旅行助手」搜索城市、查看附近推荐，也可以直接问 AI。'],
  ['art', '把故事留在地图上', '打开「足迹」，点「写回忆」记录地点、照片和旅途见闻。'],
] as const;
const steps = ['旅行兴趣', '旅行节奏', '出行方式'];
const titles = ['喜欢什么样的风景？', '喜欢怎样的节奏？', '出门习惯怎么走？'];
const descriptions = [
  '选几个你喜欢的主题，让第一份行程更合你的心意。',
  '没有标准答案，按自己舒服的节奏来。',
  '作为新行程的默认选项，每次出发前都可以调整。',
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
          <span>把日子过成旅程</span>
        </div>
        <div className="onboarding-story-copy">
          <span className="onboarding-small-title">A JOURNEY, YOUR WAY</span>
          <h1>
            把喜欢的风景，
            <br />
            放进行程里。
          </h1>
          <p>
            不必照着别人的清单出发。
            <br />
            从你的喜欢开始，找到自己的旅行方式。
          </p>
          <div className="onboarding-story-rule" />
          <span className="onboarding-story-caption">
            {step === 1 ? '杭州 · 在湖山之间，慢下来' : '北京 · 在日落之前，遇见一座城'}
          </span>
        </div>
        <div className="onboarding-story-bottom">
          <span>为下一次出发，留一点期待。</span>
          <span aria-hidden="true">{step === 1 ? '30° N · 120° E' : '40° N · 116° E'}</span>
        </div>
      </aside>

      <section className="onboarding-panel" aria-label="首次旅行偏好设置">
        <header className="onboarding-topbar">
          <span>很高兴认识你，{user.displayName || '旅行者'}</span>
          <button type="button" disabled={saving} onClick={() => void finish(true)}>
            {skipping ? '正在跳过…' : '暂时跳过'}
            <span aria-hidden="true">↗</span>
          </button>
        </header>
        <div className="onboarding-content">
          {guide ? (
            <section className="welcome-guide" aria-label="新手引导">
              <h2 tabIndex={-1} ref={heading}>
                第一趟旅行，从这里开始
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
              <p>偏好会用于新行程，以后也能在「我的」里修改。</p>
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
                      <span>随心选择，可以多选</span>
                      <span role="status" aria-live="polite">
                        {selected.length ? `已选 ${selected.length} 项` : '可以直接继续'}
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
                <span className="onboarding-summary-label">你的旅行底色</span>
                <p>
                  {selected.length
                    ? selected.map((id) => themeLabels[id]).join(' · ')
                    : '保留好奇，不设边界'}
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
                <span className="onboarding-footer-note">偏好会用于新行程的默认设置</span>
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
                  {saving ? '正在保存…' : step === 2 ? '开启我的旅程' : '下一步'}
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
