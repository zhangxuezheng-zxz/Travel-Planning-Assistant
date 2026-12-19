import { useAccount } from '../shell/account-settings';
import { locateDevice } from '../../lib/device-preferences';
import { generatePlan, scheduleGroups } from '@travel/shared/recommendation-engine';
import type { Destination, PlanningInput, Proposal, ScheduleDay } from '@travel/shared';
import { TripApiError, toDraftPlanningInput } from './trip-draft-client';
import { planningErrorMessage, tripErrorMessage } from './trip-errors';
import { useEffect, useMemo, useRef, useState } from 'react';
import { beijing, listPlaces, type Attraction } from '../../data/beijing';
import {
  dateError,
  movePlace,
  paceOptions,
  reorderPlace,
  type LocalTrip,
  type PlanningDraft,
} from '../../data/planner';
import { loadPlanner, savePlanner, type PlannerState } from '../../data/planner-storage';
import { wgs84ToGcj02 } from '../../lib/coords';
import { groupCitiesByProvince, searchCities } from '../../lib/city-hierarchy';
import './trip-create.css';
import { plannerThemeLabels, themeLabels, transportLabels } from '../profile/travel-preferences';

const defaultPlaces = listPlaces(beijing.id);
const dayDate = new Intl.DateTimeFormat('zh-CN', {
  month: 'long',
  day: 'numeric',
  weekday: 'short',
  timeZone: 'UTC',
});
function chineseDate(value: string) {
  if (!value) return '年　月　日';
  const [year, month, day] = value.split('-');
  return `${year}年${Number(month)}月${Number(day)}日`;
}

function TripDateField({
  label,
  value,
  min,
  onChange,
}: {
  label: string;
  value: string;
  min?: string;
  onChange: (value: string) => void;
}) {
  // 保留系统日历、日期约束和 ISO 提交值，展示文本不依赖设备区域设置。
  return (
    <label className="field-label">
      {label}
      <span className="trip-date-input">
        <span aria-hidden="true">{chineseDate(value)}</span>
        <input
          type="date"
          lang="zh-CN"
          aria-label={label}
          value={value}
          min={min}
          onChange={(event) => onChange(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (
              (event.key === 'Enter' || event.key === ' ') &&
              'showPicker' in event.currentTarget
            ) {
              event.preventDefault();
              event.currentTarget.click();
            }
          }}
          onClick={(event) => {
            try {
              event.currentTarget.showPicker?.();
            } catch {
              /* 支持系统原生点击操作。 */
            }
          }}
        />
      </span>
    </label>
  );
}

function scheduleDateRange(start: string, end: string) {
  const [year, month, day] = start.split('-').map(Number);
  const [endYear, endMonth, endDay] = end.split('-').map(Number);
  const first = `${month}月${day}日`;
  const last = `${endMonth}月${endDay}日`;
  if (year !== endYear) return `${year}年${first}—${endYear}年${last}`;
  if (start === end) return first;
  return `${first}—${month === endMonth ? `${endDay}日` : last}`;
}
function Icon({
  name,
  size = 20,
}: {
  name: 'arrow' | 'pin' | 'check' | 'close' | 'calendar' | 'search';
  size?: number;
}) {
  const paths = {
    arrow: 'M5 12h14m-6-6 6 6-6 6',
    pin: 'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
    check: 'm5 12 4 4L19 6',
    close: 'm6 6 12 12M6 18 18 6',
    calendar: 'M8 2v4m8-4v4M3 10h18M3 4h18v18H3Z',
    search: 'm21 21-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z',
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
function scheduleDurations(schedule: ScheduleDay[] | undefined) {
  const map = new Map<string, number>();
  for (const day of schedule ?? []) {
    for (const item of day.items) map.set(item.placeId, item.durationMinutes);
  }
  return map;
}

function DurationField({
  value,
  suggested,
  onCommit,
  disabled,
}: {
  value: number;
  suggested: number;
  onCommit: (minutes: number) => void;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => {
    setDraft(String(value));
  }, [value]);
  function commit() {
    const minutes = Number(draft);
    if (Number.isInteger(minutes) && minutes >= 15 && minutes <= 720) {
      if (minutes !== value) onCommit(minutes);
      else setDraft(String(value));
    } else {
      setDraft(String(value));
    }
  }
  return (
    <label className="schedule-duration-field">
      <span>游览时长</span>
      <span className="schedule-duration-input">
        <input
          type="number"
          min={15}
          max={720}
          step={5}
          inputMode="numeric"
          disabled={disabled}
          value={draft}
          onChange={(event) => {
            const next = event.target.value;
            setDraft(next);
            const minutes = Number(next);
            if (Number.isInteger(minutes) && minutes >= 15 && minutes <= 720 && minutes !== value)
              onCommit(minutes);
          }}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              commit();
              event.currentTarget.blur();
            }
          }}
        />
        分钟
      </span>
      <small>建议 {suggested} 分钟</small>
    </label>
  );
}

export interface TripCreateResult {
  cityId: string;
  planningInput: {
    startDate: string;
    endDate: string;
    themes: string[];
    pace: PlanningDraft['pace'];
    transportMode: PlanningDraft['transport'];
    dailyBudget?: number | null;
    selectedPlaceIds: string[];
  };
  trip: LocalTrip;
}
export interface TripDraftStorage {
  load: () => PlannerState;
  save: (state: PlannerState) => boolean;
}
export interface NewTripPageProps {
  locationAttempted?: { current: boolean };
  onOnlineSearch?: (keyword: string) => Promise<Attraction[]>;
  onBack: () => void;
  onSaveDraft?: (input: { title: string; draft: PlanningDraft }) => void | Promise<void>;
  onGenerateProposal?: (draft: PlanningDraft) => Promise<Proposal>;
  onPrepareProposal?: (draft: PlanningDraft) => Promise<Proposal>;
  onComplete?: (result: TripCreateResult) => void | Promise<void>;
  initialState?: PlannerState;
  preferenceDefaults?: Pick<PlanningDraft, 'themes' | 'pace' | 'transport' | 'dailyBudget'>;
  initialView?: 'wizard' | 'trip';
  onAcceptRecommendation?: (input: {
    proposal: Proposal;
    draft: PlanningDraft;
    title: string;
  }) => Promise<void>;
  initialStep?: number;
  storage?: TripDraftStorage;
  initialSchedule?: ScheduleDay[];
  initialTitle?: string;
  pageTitle?: string;
  catalogPlaces?: Attraction[];
  city?: { id: string; name: string };
  resetControl?: { allowed: boolean; onChange: (allowed: boolean) => void };
  readOnly?: boolean;
  cities?: Destination[];
  provinces?: Destination[];
  onCityChange?: (city: Destination) => void;
  reverseGeocode?: (
    longitude: number,
    latitude: number,
  ) => Promise<{
    placeName: string;
    cityId: string | null;
    cityAdcode: string | null;
    warnings: unknown[];
  }>;
}
const browserDraftStorage: TripDraftStorage = { load: loadPlanner, save: savePlanner };
export default function NewTripPage({
  locationAttempted,
  onOnlineSearch,
  onBack,
  onSaveDraft,
  onGenerateProposal,
  onPrepareProposal,
  onComplete,
  initialState,
  preferenceDefaults,
  initialView = 'wizard',
  onAcceptRecommendation,

  storage = browserDraftStorage,
  initialSchedule,
  initialTitle = '我的旅行',
  pageTitle = '新建行程',
  catalogPlaces = defaultPlaces,
  city = beijing,
  resetControl,
  readOnly = false,
  cities = [],
  provinces = [],

  onCityChange,
  reverseGeocode,
}: NewTripPageProps) {
  const places = catalogPlaces;
  const byId = new Map(places.map((place) => [place.id, place]));
  const [initial] = useState(() => initialState ?? storage.load());
  const [draft, setDraft] = useState(initial.draft);
  const budgetInvalid =
    draft.dailyBudget != null &&
    (!Number.isInteger(draft.dailyBudget) || draft.dailyBudget < 1 || draft.dailyBudget > 100000);
  const samePreferences =
    preferenceDefaults &&
    draft.pace === preferenceDefaults.pace &&
    draft.transport === preferenceDefaults.transport &&
    (draft.dailyBudget ?? null) === (preferenceDefaults.dailyBudget ?? null) &&
    draft.themes.length === preferenceDefaults.themes.length &&
    draft.themes.every((theme) => preferenceDefaults.themes.includes(theme));
  const [planningTitle, setPlanningTitle] = useState(initial.trip?.title ?? initialTitle);
  const [trip, setTrip] = useState<LocalTrip | null>(() => {
    const initialTrip = initial.trip;
    if (!initialTrip || initialTrip.durations || !initialSchedule?.length) return initialTrip;
    const scheduled = Object.fromEntries(
      initialSchedule.flatMap((day) =>
        day.items.map((item) => [item.placeId, item.durationMinutes] as const),
      ),
    );
    return Object.keys(scheduled).length ? { ...initialTrip, durations: scheduled } : initialTrip;
  });
  const [view, setView] = useState<'wizard' | 'trip'>(
    initialView === 'trip' && initial.trip ? 'trip' : 'wizard',
  );

  const [daySearch, setDaySearch] = useState<{ date: string; query: string } | null>(null);
  const [query, setQuery] = useState('');
  const [onlineIds, setOnlineIds] = useState<string[]>([]);
  const [searchStatus, setSearchStatus] = useState('');
  const sequence = useRef(0);
  const [searching, setSearching] = useState(false);
  async function searchOnline() {
    if (!onOnlineSearch || !query.trim()) return;
    const n = ++sequence.current;
    setSearching(true);
    setSearchStatus('');
    try {
      const results = await onOnlineSearch(query.trim());
      if (sequence.current !== n) return;
      setOnlineIds(results.map((p) => p.id));
      setSearchStatus(results.length ? '' : '当前城市没有找到匹配的地点。');
    } catch (failure) {
      if (sequence.current === n)
        setSearchStatus(
          failure instanceof TripApiError && failure.status === 404
            ? '当前服务尚未开通联网景点搜索。'
            : '联网搜索失败，请稍后重试。',
        );
    } finally {
      if (sequence.current === n) setSearching(false);
    }
  }
  const [cityQuery, setCityQuery] = useState(city.name);
  const [locationMsg, setLocationMsg] = useState('');

  const autoLocate = useAccount()?.autoLocate;
  const cityTouched = useRef(false);
  const [cityFocused, setCityFocused] = useState(false);
  const [cityProvinceId, setCityProvinceId] = useState<string | null>(null);
  const cityGroups = useMemo(() => groupCitiesByProvince(provinces, cities), [provinces, cities]);
  const cityMatches = useMemo(
    () => searchCities(cities, provinces, cityQuery),
    [cities, provinces, cityQuery],
  );
  const activeCityGroup = cityGroups.find((group) => group.province.id === cityProvinceId);
  useEffect(() => {
    if (
      !autoLocate ||
      !onCityChange ||
      !reverseGeocode ||
      locationAttempted?.current ||
      !navigator.geolocation
    )
      return;
    let active = true;
    const timer = window.setTimeout(() => {
      if (locationAttempted) locationAttempted.current = true;
      const failed = () => {
        if (active && !cityTouched.current) setLocationMsg('未能定位，可手动选择目的地。');
      };
      locateDevice(
        async ({ coords }) => {
          if (!active || cityTouched.current) return;
          try {
            const point = wgs84ToGcj02(coords.longitude, coords.latitude);
            const result = await reverseGeocode(point.longitude, point.latitude);
            if (!active || cityTouched.current) return;
            const match = cities.find((c) => c.id === result.cityId);
            if (!match) return failed();
            setCityQuery(match.name);
            if (match.id !== city.id) onCityChange(match);
          } catch {
            failed();
          }
        },
        failed,
        { timeout: 10000, maximumAge: 300000 },
      );
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [autoLocate, cities, city.id, locationAttempted, onCityChange, reverseGeocode]);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(true);
  const saveInFlight = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submitSuccess, setSubmitSuccess] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleError, setTitleError] = useState('');
  const [generating, setGenerating] = useState(false);
  const [preparedKey, setPreparedKey] = useState('');
  const [prepareIssue, setPrepareIssue] = useState('');
  const [prepareRetry, setPrepareRetry] = useState(0);
  const draftKey = JSON.stringify([
    draft.cityId,
    draft.startDate,
    draft.endDate,
    [...draft.themes].sort(),
    draft.pace,
    draft.transport,
    [...draft.selectedPlaceIds].sort(),
  ]);
  const latestDraft = useRef(draft);
  latestDraft.current = draft;
  useEffect(() => {
    if (!onPrepareProposal || readOnly || view !== 'wizard') return;
    const value = latestDraft.current;
    if (!value.selectedPlaceIds.length || dateError(value.startDate, value.endDate)) return;
    let active = true;
    let expiry: ReturnType<typeof setTimeout>;
    setPreparedKey('');
    setPrepareIssue('');
    const timer = setTimeout(() => {
      void onPrepareProposal(structuredClone(value))
        .then((proposal) => {
          if (!active) return;
          setPreparedKey(draftKey);
          expiry = setTimeout(
            () => {
              setPreparedKey('');
              setPrepareRetry((n) => n + 1);
            },
            Math.max(100, Math.min(300000, Date.parse(proposal.expiresAt) - Date.now()) - 1500),
          );
        })
        .catch((error) => {
          if (active) setPrepareIssue(planningErrorMessage(error, value.transport));
        });
    }, 600);
    return () => {
      active = false;
      clearTimeout(timer);
      clearTimeout(expiry);
    };
  }, [onPrepareProposal, readOnly, view, draftKey, prepareRetry]);
  const [previewInfo, setPreviewInfo] = useState<Pick<Proposal, 'warnings' | 'source'> | null>(
    null,
  );
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftSaveMessage, setDraftSaveMessage] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const inputRevision = useRef(0);
  useEffect(() => {
    try {
      setSaved(storage.save({ draft, trip }));
    } catch {
      setSaved(false);
    }
    setSubmitSuccess(false);
  }, [draft, trip, storage]);
  useEffect(() => {
    heading.current?.focus();
  }, [view]);

  async function saveRemoteDraft() {
    if (!onSaveDraft || savingDraft || budgetInvalid) return;
    setSavingDraft(true);
    setDraftSaveMessage('');
    try {
      await onSaveDraft({
        title: trip?.title.trim() || initialTitle,
        draft: structuredClone(draft),
      });
      setDraftSaveMessage('此次草稿快照已保存到服务器。');
    } catch (error) {
      setDraftSaveMessage(tripErrorMessage(error));
    } finally {
      setSavingDraft(false);
    }
  }
  const pace = paceOptions.find((option) => option.value === draft.pace)!;
  const selected = draft.selectedPlaceIds.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));

  const input = {
    ...toDraftPlanningInput(draft),
    startDate: draft.startDate,
    endDate: draft.endDate,
    selectedPlaceIds: draft.selectedPlaceIds,
  } as PlanningInput;
  const matchCount = (place: Attraction) =>
    place.categories.filter((theme) => input.themes.includes(theme)).length;
  const visible = query.trim()
    ? places.filter(
        (place) =>
          onlineIds.includes(place.id) ||
          `${place.name}${place.district}${place.address}`.includes(query.trim()),
      )
    : places
        .filter((place) => !input.themes.length || matchCount(place) > 0)
        .sort((a, b) => matchCount(b) - matchCount(a));
  function patch(value: Partial<PlanningDraft>) {
    inputRevision.current += 1;
    setDraft((previous) => ({ ...previous, ...value }));
    setError('');
  }
  function toggle(id: string) {
    patch({
      selectedPlaceIds: draft.selectedPlaceIds.includes(id)
        ? draft.selectedPlaceIds.filter((value) => value !== id)
        : [...draft.selectedPlaceIds, id],
    });
  }
  async function next() {
    if (generating || budgetInvalid) return;
    if (cityQuery.trim() !== city.name) {
      setError('请从搜索结果选择目的地城市。');
      return;
    }
    const message = dateError(draft.startDate, draft.endDate);
    if (message) {
      setError(message);
      return;
    }
    if (!selected.length) {
      setError('请至少选择一个景点，再生成行程。');
      return;
    }
    if (onAcceptRecommendation && !planningTitle.trim()) {
      setError('请填写行程名称。');
      return;
    }
    setGenerating(true);
    setError('');
    const generatingRevision = inputRevision.current;
    try {
      const proposal = await onGenerateProposal?.(structuredClone(draft));
      const plan = proposal ?? generatePlan(places, input);
      if (generatingRevision !== inputRevision.current) {
        setError('规划条件已变化，请按最新选择重新生成。');
        return;
      }
      if (plan.unassignedPlaceIds.length) {
        setError(
          '以下景点无法放入当前日期与节奏：' +
            plan.unassignedPlaceIds.map((id) => byId.get(id)?.name ?? id).join('、') +
            '。请增加天数、调整节奏或减少景点。',
        );
        return;
      }
      if (proposal && onAcceptRecommendation) {
        await onAcceptRecommendation({ proposal, draft, title: planningTitle.trim() });
        onBack();
        return;
      }
      setPreviewInfo({ warnings: plan.warnings, source: plan.source });
      setTrip({
        title: trip?.title ?? initialTitle,
        themes: [...draft.themes],
        pace: draft.pace,
        transport: draft.transport,
        days: plan.days.map((day) => ({
          date: day.date,
          placeIds: day.items.map((item) => item.placeId),
        })),
        updatedAt: new Date().toISOString(),
      });
      setView('trip');
    } catch (error) {
      setError(planningErrorMessage(error, draft.transport));
    } finally {
      setGenerating(false);
    }
  }
  function changeDays(days: LocalTrip['days']) {
    setTrip((previous) =>
      previous ? { ...previous, days, updatedAt: new Date().toISOString() } : null,
    );
  }
  function changeDuration(placeId: string, minutes: number) {
    setTrip((previous) =>
      previous
        ? {
            ...previous,
            durations: { ...(previous.durations ?? {}), [placeId]: minutes },
            updatedAt: new Date().toISOString(),
          }
        : null,
    );
    setError('');
  }
  function removeDuration(placeId: string) {
    setTrip((previous) => {
      if (!previous?.durations || !(placeId in previous.durations)) return previous;
      const next = { ...previous.durations };
      delete next[placeId];
      return {
        ...previous,
        durations: Object.keys(next).length ? next : undefined,
        updatedAt: new Date().toISOString(),
      };
    });
  }
  function leave() {
    onBack();
  }
  async function complete() {
    if (!trip || saveInFlight.current) return;
    if (!trip.title.trim()) {
      setSubmitError('请填写行程名称。');
      return;
    }
    if (!trip.days.some((day) => day.placeIds.length)) {
      setSubmitError('请至少保留一个景点。');
      return;
    }
    if (tripPlan?.unassignedPlaceIds.length) {
      setSubmitError('编辑后的安排超出每日容量，请移动或减少景点后保存。');
      return;
    }
    saveInFlight.current = true;
    setSubmitting(true);
    setSubmitError('');
    setSubmitSuccess(false);
    try {
      if (onComplete)
        await onComplete({
          cityId: city.id,
          planningInput: {
            startDate: trip.days[0]!.date,
            endDate: trip.days.at(-1)!.date,
            themes: trip.themes,
            pace: trip.pace,
            transportMode: trip.transport,
            dailyBudget: draft.dailyBudget,
            selectedPlaceIds: trip.days.flatMap((day) => day.placeIds),
          },
          trip,
        });
      else if (!storage.save({ draft, trip })) throw new Error('Local save failed');
      setSubmitSuccess(true);
      if (onComplete) onBack();
    } catch (error) {
      setSubmitError(tripErrorMessage(error));
    } finally {
      saveInFlight.current = false;
      setSubmitting(false);
    }
  }
  const tripPlan = trip
    ? scheduleGroups(
        places.map((place) => {
          const custom = trip.durations?.[place.id];
          return custom !== undefined && Number.isInteger(custom) && custom > 0
            ? { ...place, suggestedDurationMinutes: custom }
            : place;
        }),
        {
          ...toDraftPlanningInput({
            ...draft,
            ...trip,
            startDate: trip.days[0]?.date ?? '',
            endDate: trip.days.at(-1)?.date ?? '',
            selectedPlaceIds: trip.days.flatMap((day) => day.placeIds),
          }),
          startDate: trip.days[0]?.date ?? '',
          endDate: trip.days.at(-1)?.date ?? '',
          selectedPlaceIds: trip.days.flatMap((day) => day.placeIds),
        } as PlanningInput,
        trip.days,
      )
    : null;
  const previewWarnings = [
    ...new Map(
      [...(tripPlan?.warnings ?? []), ...(previewInfo?.warnings ?? [])].map((warning) => [
        warning.code + ':' + warning.message,
        warning,
      ]),
    ).values(),
  ];
  const initialDurationMap = scheduleDurations(initialSchedule);
  const initialDurationsMatch =
    !!initialSchedule &&
    !!trip &&
    [...initialDurationMap.entries()].every(
      ([placeId, minutes]) =>
        (trip.durations?.[placeId] ?? byId.get(placeId)?.suggestedDurationMinutes) === minutes,
    );
  const timing = new Map(
    (initialSchedule &&
    initial.trip &&
    trip &&
    initialDurationsMatch &&
    JSON.stringify(initial.trip.days) === JSON.stringify(trip.days) &&
    initial.trip.pace === trip.pace &&
    initial.trip.transport === trip.transport
      ? initialSchedule
      : tripPlan?.days
    )?.flatMap((day) => day.items.map((item) => [item.placeId, item] as const)) ?? [],
  );
  const allocated = new Set(trip?.days.flatMap((day) => day.placeIds) ?? []);
  const tripPace = paceOptions.find((option) => option.value === trip?.pace) ?? pace;
  function chooseCityOption(option: Destination) {
    if (
      option.id !== city.id &&
      selected.length &&
      !window.confirm('更换目的地会清空已选景点，确认更换吗？')
    ) {
      setCityQuery(city.name);
      setCityFocused(false);
      setCityProvinceId(null);
      return;
    }
    cityTouched.current = true;
    setCityQuery(option.name);
    setCityFocused(false);
    setCityProvinceId(null);
    if (option.id !== city.id) onCityChange?.(option);
  }
  function renderCityOption(option: Destination) {
    return (
      <button
        key={option.id}
        type="button"
        className="city-results-option"
        aria-current={option.id === city.id ? 'true' : undefined}
        onClick={() => chooseCityOption(option)}
      >
        {option.name}
      </button>
    );
  }
  const replanOption = resetControl && !readOnly && (
    <label className="replan-option">
      <input
        type="checkbox"
        checked={resetControl.allowed}
        onChange={(event) => resetControl.onChange(event.target.checked)}
      />
      <span>
        <strong>允许重新规划</strong>
        <small>修改规划条件或景点会替换每日安排，并清空已添加的活动。</small>
      </span>
    </label>
  );
  return (
    <div className="trip-create-page">
      <main
        className="page"
        inert={submitting || savingDraft || generating}
        aria-busy={submitting || savingDraft || generating}
      >
        {view === 'wizard' ? (
          <section className="planner" aria-label={`创建${city.name}行程`}>
            <div className="wizard-main">
              <header className="wizard-header">
                <h1>{pageTitle}</h1>
                <button
                  className="icon-button"
                  aria-label={onAcceptRecommendation ? '返回行程详情' : '关闭创建流程并保留草稿'}
                  onClick={leave}
                >
                  <Icon name="close" />
                </button>
              </header>
              <div className="wizard-body quick-create">
                <section className="plan-section plan-basics" aria-label="目的地与日期">
                  {onAcceptRecommendation && (
                    <label className="field-label">
                      行程名称
                      <input
                        value={planningTitle}
                        maxLength={120}
                        onChange={(event) => setPlanningTitle(event.target.value)}
                      />
                    </label>
                  )}
                  <label className="field-label" htmlFor="city">
                    目的地
                  </label>
                  <input
                    id="city"
                    className={cityTouched.current ? '' : 'located-city'}
                    type="search"
                    disabled={!onCityChange}
                    placeholder="输入城市名称"
                    value={cityQuery}
                    onFocus={(event) => {
                      cityTouched.current = true;
                      setCityFocused(true);
                      event.target.select();
                    }}
                    onChange={(event) => {
                      setCityQuery(event.target.value);
                      setCityFocused(true);
                      setLocationMsg('');
                    }}
                  />
                  {cityFocused && (
                    <div className="city-results city-results-hierarchy">
                      {cityQuery.trim() && cityQuery.trim() !== city.name ? (
                        cityMatches.length ? (
                          cityMatches.map(renderCityOption)
                        ) : (
                          <p className="city-results-empty">没有匹配的城市</p>
                        )
                      ) : activeCityGroup ? (
                        <>
                          <button
                            type="button"
                            className="city-results-back"
                            onClick={() => setCityProvinceId(null)}
                          >
                            ← 返回省份
                          </button>
                          <p className="city-results-title">{activeCityGroup.province.name}</p>
                          {activeCityGroup.cities.map(renderCityOption)}
                        </>
                      ) : cityGroups.length ? (
                        cityGroups.map((group) => (
                          <button
                            key={group.province.id}
                            type="button"
                            className="city-province-button"
                            onClick={() => setCityProvinceId(group.province.id)}
                          >
                            <span>{group.province.name}</span>
                            <small>{group.cities.length} 个城市</small>
                          </button>
                        ))
                      ) : (
                        cities.slice(0, 30).map(renderCityOption)
                      )}
                      <button
                        type="button"
                        className="city-results-close"
                        onClick={() => {
                          setCityQuery(city.name);
                          setCityFocused(false);
                          setCityProvinceId(null);
                        }}
                      >
                        收起
                      </button>
                    </div>
                  )}
                  {locationMsg && <small role="status">{locationMsg}</small>}
                  <div className="date-fields">
                    <TripDateField
                      label="出发日期"
                      value={draft.startDate}
                      onChange={(startDate) => patch({ startDate })}
                    />
                    <span className="date-separator" aria-hidden="true">
                      →
                    </span>
                    <TripDateField
                      label="返程日期"
                      value={draft.endDate}
                      min={draft.startDate || undefined}
                      onChange={(endDate) => patch({ endDate })}
                    />
                  </div>
                </section>
                <section className="plan-section plan-preferences" aria-label="行程偏好">
                  <div className="preference-origin">
                    <strong>本次旅行偏好</strong>
                    {preferenceDefaults && (
                      <button
                        type="button"
                        disabled={samePreferences}
                        onClick={() =>
                          patch({ ...preferenceDefaults, themes: [...preferenceDefaults.themes] })
                        }
                      >
                        {samePreferences ? '已用我的偏好' : '恢复我的偏好'}
                      </button>
                    )}
                  </div>
                  <p className="preference-copy">修改只对本次行程生效，不会更改「我的」设置。</p>
                  <fieldset className="pace-field">
                    <legend>行程节奏</legend>
                    <div className="theme-options">
                      {paceOptions.map((option) => (
                        <button
                          key={option.value}
                          className={draft.pace === option.value ? 'theme selected' : 'theme'}
                          aria-pressed={draft.pace === option.value}
                          onClick={() => patch({ pace: option.value })}
                        >
                          {option.name}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                  <fieldset>
                    <legend>旅行偏好（可多选）</legend>
                    <div className="theme-options">
                      {(Object.keys(themeLabels) as (keyof typeof themeLabels)[]).map((key) => {
                        const value = plannerThemeLabels[key];
                        const active = draft.themes.includes(value);
                        return (
                          <button
                            key={key}
                            type="button"
                            aria-pressed={active}
                            className={active ? 'theme selected' : 'theme'}
                            onClick={() =>
                              patch({
                                themes: active
                                  ? draft.themes.filter((theme) => theme !== value)
                                  : [...draft.themes, value],
                              })
                            }
                          >
                            {themeLabels[key]}
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>
                  <fieldset className="pace-field">
                    <legend>交通方式</legend>
                    <div className="theme-options">
                      {(Object.keys(transportLabels) as PlanningDraft['transport'][]).map(
                        (mode) => (
                          <button
                            key={mode}
                            type="button"
                            className={draft.transport === mode ? 'theme selected' : 'theme'}
                            aria-pressed={draft.transport === mode}
                            onClick={() => patch({ transport: mode })}
                          >
                            {transportLabels[mode]}
                          </button>
                        ),
                      )}
                    </div>
                  </fieldset>
                  <label className="trip-budget">
                    每日预算（元 / 人）
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={100000}
                      step={1}
                      placeholder="选填"
                      value={draft.dailyBudget ?? ''}
                      aria-invalid={budgetInvalid}
                      onChange={(event) =>
                        patch({
                          dailyBudget:
                            event.target.value === '' ? null : Number(event.target.value),
                        })
                      }
                    />
                  </label>
                  {budgetInvalid && (
                    <p role="alert" className="error">
                      请输入 1 至 100000 之间的整数，或留空。
                    </p>
                  )}
                </section>
                <section className="plan-section plan-sights" aria-label="选择景点">
                  <div className="plan-sights-heading">
                    <label className="field-label" htmlFor="place-query">
                      {query.trim() ? '搜索景点' : '推荐景点'}
                    </label>
                    {selected.length > 0 && (
                      <span aria-live="polite">已选 {selected.length} 处</span>
                    )}
                  </div>
                  <div className="search">
                    <input
                      id="place-query"
                      type="search"
                      placeholder={`搜索${city.name}的景点`}
                      value={query}
                      onChange={(e) => {
                        sequence.current++;
                        setQuery(e.target.value);
                        setOnlineIds([]);
                        setSearching(false);
                        setSearchStatus('');
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.nativeEvent.isComposing) void searchOnline();
                      }}
                    />
                    {onOnlineSearch && (
                      <button
                        className="secondary"
                        disabled={!query.trim() || searching}
                        onClick={() => void searchOnline()}
                      >
                        {searching ? '搜索中…' : '联网搜索'}
                      </button>
                    )}
                  </div>
                  {searchStatus && <small role="status">{searchStatus}</small>}
                  {selected.length > 0 && (
                    <div className="theme-options" aria-label="已选景点">
                      {selected.map((p) => (
                        <button
                          className="theme selected"
                          key={p.id}
                          onClick={() => toggle(p.id)}
                          aria-label={`移除${p.name}`}
                        >
                          {p.name} ×
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="quick-places">
                    {visible.map((p) => (
                      <button
                        key={p.id}
                        aria-pressed={draft.selectedPlaceIds.includes(p.id)}
                        onClick={() => toggle(p.id)}
                      >
                        <span>
                          {p.name}
                          <small>{p.address}</small>
                        </span>
                        <b>{draft.selectedPlaceIds.includes(p.id) ? '✓' : '＋'}</b>
                      </button>
                    ))}
                  </div>
                  {!visible.length && !searchStatus && (
                    <small>
                      {query
                        ? '本地目录未找到，可点击联网搜索。'
                        : input.themes.length
                          ? '暂无匹配偏好的景点，可调整偏好或直接搜索。'
                          : '输入想去的景点名称进行搜索。'}
                    </small>
                  )}
                </section>
                {error && (
                  <p id="wizard-error" className="error" role="alert">
                    {error}
                  </p>
                )}
                {draftSaveMessage && (
                  <p className="notice" role="status">
                    {draftSaveMessage}
                  </p>
                )}
              </div>
              <footer className="wizard-footer">
                {replanOption}
                <span className={saved ? 'save-status' : 'save-status error'} role="status">
                  {saved ? '草稿已保存至本浏览器' : '本地保存失败，请勿关闭页面'}
                </span>
                {onSaveDraft && !onAcceptRecommendation && (
                  <button
                    className="secondary"
                    disabled={savingDraft || budgetInvalid}
                    onClick={() => void saveRemoteDraft()}
                  >
                    {savingDraft ? '保存中…' : '保存草稿'}
                  </button>
                )}
                {onPrepareProposal && draft.selectedPlaceIds.length > 0 && (
                  <span role="status">
                    {preparedKey === draftKey
                      ? '方案已准备好'
                      : prepareIssue || '正在提前准备路线与分日安排…'}
                  </span>
                )}
                {prepareIssue && (
                  <button type="button" onClick={() => setPrepareRetry((n) => n + 1)}>
                    重新准备
                  </button>
                )}
                <button
                  className="primary"
                  disabled={
                    budgetInvalid || generating || (!!onPrepareProposal && preparedKey !== draftKey)
                  }
                  onClick={() => void next()}
                >
                  {generating
                    ? '正在生成…'
                    : onAcceptRecommendation
                      ? '重新生成并保存'
                      : '生成行程'}
                </button>
              </footer>
            </div>
          </section>
        ) : (
          trip && (
            <section className="trip-view">
              <header className="daily-nav">
                <button
                  className="icon-button page-return"
                  aria-label="返回行程列表"
                  onClick={leave}
                >
                  ‹
                </button>
                <h1 ref={heading} tabIndex={-1}>
                  每日安排
                </h1>
                {!readOnly && (
                  <button
                    className="secondary"
                    onClick={() => {
                      setError('');
                      setView('wizard');
                    }}
                  >
                    修改规划条件
                  </button>
                )}
              </header>
              <div className="daily-title">
                {editingTitle && !readOnly ? (
                  <label className="field-label">
                    行程名称
                    <input
                      autoFocus
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' && !event.nativeEvent.isComposing)
                          event.currentTarget.blur();
                      }}
                      value={trip.title}
                      maxLength={80}
                      onChange={(event) => {
                        setTrip({
                          ...trip,
                          title: event.target.value,
                          updatedAt: new Date().toISOString(),
                        });
                        setTitleError('');
                      }}
                      onBlur={() => {
                        setEditingTitle(false);
                        if (!trip.title.trim()) {
                          setTrip({
                            ...trip,
                            title: `我的${city.name}之旅`,
                            updatedAt: new Date().toISOString(),
                          });
                          setTitleError('名称不能为空，已恢复默认名称。');
                        }
                      }}
                    />
                  </label>
                ) : (
                  <>
                    <h2>
                      {trip.title === '我的旅行'
                        ? `${city.name.replace(/市$/, '')} ${trip.days.length} 日游`
                        : trip.title}
                    </h2>
                    {!readOnly && (
                      <button className="daily-link" onClick={() => setEditingTitle(true)}>
                        改名
                      </button>
                    )}
                  </>
                )}
              </div>
              <p className="daily-context">
                {trip.title !== '我的旅行' &&
                  !trip.title.includes(city.name.replace(/市$/, '')) &&
                  `${city.name} · `}
                {scheduleDateRange(trip.days[0].date, trip.days[trip.days.length - 1].date)} ·{' '}
                {trip.days.length}天
              </p>
              {!readOnly && titleError && <p role="status">{titleError}</p>}
              <div className="recommendation-warnings">
                {!!previewWarnings.length && (
                  <details className="daily-note">
                    <summary>时间为参考，开放及预约信息请行前确认</summary>
                    <ul>
                      {previewInfo && (
                        <li>{previewInfo.source === 'rule' ? '规则规划' : 'AI 辅助规划'}</li>
                      )}
                      {previewWarnings.map((warning) => (
                        <li key={warning.code + ':' + warning.message}>{warning.message}</li>
                      ))}
                    </ul>
                  </details>
                )}
                {tripPlan?.unassignedPlaceIds.length ? (
                  <p className="warning" role="alert">
                    待调整景点：
                    {tripPlan.unassignedPlaceIds.map((id) => byId.get(id)?.name).join('、')}
                  </p>
                ) : null}
              </div>
              <div className="days-grid">
                {trip.days.map((day, dayIndex) => {
                  const candidates =
                    daySearch?.date === day.date
                      ? places.filter(
                          (place) =>
                            !allocated.has(place.id) &&
                            `${place.name} ${place.address} ${place.category}`
                              .toLowerCase()
                              .includes(daySearch.query.trim().toLowerCase()),
                        )
                      : [];
                  const minutes = day.placeIds.reduce(
                    (sum, id) =>
                      sum +
                      (trip.durations?.[id] ??
                        timing.get(id)?.durationMinutes ??
                        byId.get(id)?.suggestedDurationMinutes ??
                        0),
                    0,
                  );
                  return (
                    <section className="day-card" key={day.date}>
                      <header>
                        <div className="day-heading">
                          <h3>第 {dayIndex + 1} 天</h3>
                          <time dateTime={day.date}>{dayDate.format(new Date(day.date))}</time>
                        </div>
                        {!readOnly && daySearch?.date !== day.date && (
                          <button
                            type="button"
                            className="add-place"
                            aria-label={`搜索并添加景点到第 ${dayIndex + 1} 天`}
                            disabled={allocated.size === places.length}
                            onClick={() => setDaySearch({ date: day.date, query: '' })}
                          >
                            {allocated.size === places.length ? '全部景点已安排' : '＋ 添加景点'}
                          </button>
                        )}
                        {day.placeIds.length > 0 && (
                          <span className="day-total">
                            {day.placeIds.length}个景点 · 约{Math.round(minutes / 6) / 10}小时
                          </span>
                        )}
                      </header>
                      {(day.placeIds.length > tripPace.count || minutes > tripPace.minutes) && (
                        <p className="warning">这一天比较满，可将部分景点移到其他日期。</p>
                      )}
                      <ol className="schedule-list">
                        {day.placeIds.map((id, index) => {
                          const place = byId.get(id)!;
                          const leg = timing.get(id);
                          const minutes =
                            trip.durations?.[id] ??
                            leg?.durationMinutes ??
                            place.suggestedDurationMinutes;
                          return (
                            <li key={id}>
                              <span className="schedule-time">
                                {timing.get(id)?.startTime ?? '待调整'}
                              </span>
                              <div className="schedule-name">
                                <strong>{place.name}</strong>
                                <span>游览 {minutes} 分钟</span>
                                {index > 0 &&
                                  leg?.travelTimeSource === 'provider' &&
                                  leg.travelMinutesFromPrevious > 0 && (
                                    <details className="daily-leg">
                                      <summary>
                                        查看路线 · {transportLabels[trip.transport]}
                                        {leg.travelMinutesFromPrevious}分钟
                                      </summary>
                                      <p>
                                        {byId.get(day.placeIds[index - 1])?.name} → {place.name}
                                      </p>
                                    </details>
                                  )}
                              </div>
                              {!readOnly && (
                                <details className="schedule-edit">
                                  <summary aria-label={`调整${place.name}`}>调整</summary>
                                  <div className="schedule-actions">
                                    <DurationField
                                      value={minutes}
                                      suggested={place.suggestedDurationMinutes}
                                      onCommit={(value) => changeDuration(id, value)}
                                    />
                                    <select
                                      aria-label={`移动${place.name}到日期`}
                                      value={day.date}
                                      onChange={(event) =>
                                        changeDays(movePlace(trip.days, id, event.target.value))
                                      }
                                    >
                                      {trip.days.map((target, targetIndex) => (
                                        <option key={target.date} value={target.date}>
                                          第 {targetIndex + 1} 天 · {chineseDate(target.date)}
                                        </option>
                                      ))}
                                    </select>
                                    <button
                                      aria-label={`上移${place.name}`}
                                      disabled={index === 0}
                                      onClick={() => changeDays(reorderPlace(trip.days, id, -1))}
                                    >
                                      上移
                                    </button>
                                    <button
                                      aria-label={`下移${place.name}`}
                                      disabled={index === day.placeIds.length - 1}
                                      onClick={() => changeDays(reorderPlace(trip.days, id, 1))}
                                    >
                                      下移
                                    </button>
                                    <button
                                      aria-label={`删除${place.name}`}
                                      onClick={() => {
                                        changeDays(
                                          trip.days.map((value) => ({
                                            ...value,
                                            placeIds: value.placeIds.filter(
                                              (placeId) => placeId !== id,
                                            ),
                                          })),
                                        );
                                        removeDuration(id);
                                        patch({
                                          selectedPlaceIds: draft.selectedPlaceIds.filter(
                                            (value) => value !== id,
                                          ),
                                        });
                                      }}
                                    >
                                      移除
                                    </button>
                                  </div>
                                </details>
                              )}
                            </li>
                          );
                        })}
                      </ol>
                      {!day.placeIds.length && <p className="empty compact">当天还没有景点</p>}
                      {!readOnly && daySearch?.date === day.date && (
                        <div className="day-place-search">
                          <label>
                            搜索第 {dayIndex + 1} 天的景点
                            <input
                              type="search"
                              autoFocus
                              value={daySearch.query}
                              placeholder="输入景点名、地址或类别"
                              onChange={(e) =>
                                setDaySearch({ date: day.date, query: e.target.value })
                              }
                            />
                          </label>
                          <button type="button" onClick={() => setDaySearch(null)}>
                            收起搜索
                          </button>
                          <div className="quick-places">
                            {candidates.length ? (
                              candidates.map((place) => (
                                <button
                                  type="button"
                                  key={place.id}
                                  onClick={() => {
                                    changeDays(
                                      trip.days.map((value) =>
                                        value.date === day.date
                                          ? { ...value, placeIds: [...value.placeIds, place.id] }
                                          : value,
                                      ),
                                    );
                                    patch({
                                      selectedPlaceIds: [
                                        ...new Set([...draft.selectedPlaceIds, place.id]),
                                      ],
                                    });
                                    setDaySearch(null);
                                  }}
                                >
                                  <span>
                                    {place.name}
                                    <small>{place.address}</small>
                                  </span>
                                  <b aria-hidden="true">＋</b>
                                </button>
                              ))
                            ) : (
                              <p role="status">没有匹配的未安排景点。</p>
                            )}
                          </div>
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
              <div className="submit-feedback" aria-live="polite">
                {submitError && (
                  <p className="error" role="alert">
                    {submitError}
                  </p>
                )}
                {submitSuccess && (
                  <p className="notice">
                    {onComplete ? '行程已提交完成。' : '行程已保存在本浏览器。'}
                  </p>
                )}
              </div>
              <div className="trip-footer">
                {readOnly ? (
                  <span className="save-status">查看模式 · 返回列表可继续编辑</span>
                ) : (
                  <>
                    {replanOption}
                    <span className={saved ? 'save-status' : 'error'} role="status">
                      {saved
                        ? onComplete
                          ? '已暂存，保存后同步'
                          : '已保存在当前浏览器'
                        : '暂存失败，请保留页面'}
                    </span>
                    <button
                      className="primary"
                      disabled={submitting}
                      onClick={() => void complete()}
                    >
                      {submitting ? '正在保存…' : onComplete ? '保存行程' : '保存至本浏览器'}
                    </button>
                  </>
                )}
              </div>
            </section>
          )
        )}
      </main>
    </div>
  );
}
