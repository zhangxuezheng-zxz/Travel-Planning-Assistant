import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type RefObject,
} from 'react';
import type {
  BPlaces,
  Destination,
  Place,
  ScheduleDay,
  Trip,
  TripActivity,
  TripFootprintsOverview,
  TripStayList,
  TripLogistics,
} from '@travel/shared';
import TripAddDialog from './TripAddDialog';
import { getBeijingVisitInfo } from '../../data/beijing';
import { movePlace, reorderPlace, type LocalDay } from '../../data/planner';
import { notifyHost, type TripHostEvents } from './host-integration';
import { dayPhoto } from './trip-photos';
import TripCover from './TripCover';
import TripDayTimeline from './TripDayTimeline';
import TripMap, { type TripPin } from './TripMap';
import TripPlaceCard from './TripPlaceCard';
import TripTools from './TripTools';
import TripSwipeActions, { TripOrderNumber, TripSwipeButton } from './TripSwipeActions';
import TripStayPanel from './TripStayPanel';
import TripScenicAdjustment from './TripScenicAdjustment';
import { useTripVerification } from './useTripVerification';
import TripVerificationStatus from './TripVerificationStatus';
import TripTransportPanel, { transportTime } from './TripTransportPanel';
import { stayForNight } from './trip-stays';
import RouteDisclosure from './RouteDisclosure';
import TripLegControls from './TripLegControls';
import TripPreparation from './TripPreparation';
import { bookingLabels, type BookingStatus } from './trip-booking';
import { scheduleMinutes, formatScheduleMinutes } from './trip-day';
import TripPackingPanel from './TripPackingPanel';
import { sheetHeightsFor, snapSheet, type SheetState } from './trip-sheet';
import type { TripDraftApi } from './trip-draft-client';
import { TripApiError } from './trip-draft-client';
import { tripErrorMessage } from './trip-errors';
import {
  OPEN_FOOTPRINTS_EVENT,
  footprintActionLabel,
  footprintProgress,
  syncSummary,
} from './trip-footprints';
import {
  dayStartBounds,
  changeDayStart,
  changeStopDuration,
  previewScheduleChanges,
  scheduleWindow,
} from './trip-schedule-preview';
import { repairDay } from './repair-day';
import { paceSettings } from '@travel/shared/recommendation-engine';
import { visitConflicts } from './visit-hours';
import {
  buildDays,
  formatDistanceMeters,
  formatRouteSummary,
  navigationUrl,
  routeLegKey,
  savedOrder,
  summarizeRoutes,
  transitSummary,
  transportNames,
  type RouteResult,
  canCompareRoutes,
} from './trip-map-routes';
import './trip-detail.css';
import './trip-day.css';

type RouteCache = { tripId: string; results: Map<string, BPlaces.RoutePreview> };

function focusRegion(element: HTMLElement | null) {
  element?.focus({ preventScroll: true });
  element?.scrollIntoView({ block: 'start' });
}

function readLegModes(key: string) {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (saved && typeof saved === 'object') {
      return new Map(
        Object.entries(saved).filter(
          (entry): entry is [string, BPlaces.RouteMode] =>
            typeof entry[1] === 'string' && Object.hasOwn(transportNames, entry[1]),
        ),
      );
    }
  } catch {
    // Storage can be unavailable in an embedded or private browser.
  }
  return new Map<string, BPlaces.RouteMode>();
}

function routeText(route: RouteResult | undefined, compact = false) {
  if (!route) return '正在查询路线…';
  if (route === 'unavailable') return '暂无路线';
  if (route.source === 'estimate') return `约 ${route.durationMinutes} 分钟 · 步行估算`;
  const distance = formatDistanceMeters(route.distanceMeters);
  if (compact && distance && route.source === 'provider')
    return `约 ${route.durationMinutes} 分钟 · ${distance.replace(/\s+/g, '')}`;
  const duration = `约 ${route.durationMinutes} 分钟`;
  const base = [duration, distance].filter(Boolean).join(' · ');
  return compact || route.paths?.length ? base : `${base} · 暂无轨迹`;
}

function TripSchedule({
  trip,
  places,
  previewRoute,
  routeCache,
  cityName,
  cityCode,
  editDisabled,
  onEditPlanning,
  onSaveSchedule,
  getState,
  saveState,
  api,
  onMutated,
  isUniqueLegacyOwner,
}: {
  trip: Trip;
  places: Place[];
  previewRoute?: TripDraftApi['previewRoute'];
  routeCache: RefObject<RouteCache>;
  cityName?: string;
  cityCode?: string;
  editDisabled: boolean;
  onEditPlanning: () => void;
  onSaveSchedule: (days: ScheduleDay[]) => Promise<void>;
  getState: TripDraftApi['getState'];
  saveState: TripDraftApi['saveState'];
  api: TripDraftApi;
  onMutated: (trip: Trip) => void;
  isUniqueLegacyOwner?: (destination: string, startDate: string) => Promise<boolean>;
}) {
  const [date, setDate] = useState<string | null>(null);
  const [expandedDays, setExpandedDays] = useState<ReadonlySet<string>>(
    () => new Set(trip.days.length === 1 ? trip.days.map((d) => d.date) : []),
  );
  const [toolsOpen, setToolsOpen] = useState(false);
  const [toolRequest, setToolRequest] = useState<{ id: 'stay' | 'packing'; version: number }>();
  const [stayGuideDismissed, setStayGuideDismissed] = useState(false);
  const [hotelEditRequest, setHotelEditRequest] = useState<{
    id: string;
    version: number;
    referenceName?: string;
  }>();
  const [adjustDate, setAdjustDate] = useState<string | null>(null);
  function changeHotel(id?: string, dayDate?: string) {
    const dayItems = trip.days.find((day) => day.date === dayDate)?.items;
    const returning = logistics.days
      .find((day) => day.date === dayDate)
      ?.legs?.some((leg) => leg.kind === 'return' && leg.shortfallMinutes > 0);
    const referenceId = dayItems?.at(returning ? -1 : 0)?.placeId;
    const referenceName = places.find((p) => p.id === referenceId)?.name;
    if (id)
      setHotelEditRequest((value) => ({ id, version: (value?.version ?? 0) + 1, referenceName }));
    openTool('stay');
  }
  function openTool(id: 'stay' | 'packing') {
    setToolsOpen(true);
    setToolRequest((value) => ({ id, version: (value?.version ?? 0) + 1 }));
  }
  const layout = useRef<HTMLDivElement>(null);
  const [layoutHeight, setLayoutHeight] = useState(window.innerHeight);
  useEffect(() => {
    const element = layout.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setLayoutHeight(element.clientHeight));
    observer.observe(element);
    setLayoutHeight(element.clientHeight);
    return () => observer.disconnect();
  }, []);
  const [sheetState, setSheetState] = useState<SheetState>('collapsed');
  const [routeOnly, setRouteOnly] = useState(false);
  const [sheetDragHeight, setSheetDragHeight] = useState<number | null>(null);
  const [sheetDragging, setSheetDragging] = useState(false);
  const suppressSheetClick = useRef(false);
  const sheetPointer = useRef<{ startY: number; startHeight: number; startedAt: number } | null>(
    null,
  );
  const loadToolState = useCallback(() => getState(trip.id), [getState, trip.id]);
  const saveToolState = useCallback(
    (patch: Parameters<TripDraftApi['saveState']>[1]) => saveState(trip.id, patch),
    [saveState, trip.id],
  );
  const [progressError, setProgressError] = useState('');
  const [progressSaving, setProgressSaving] = useState(false);
  const [stayList, setStayList] = useState<TripStayList>({ items: [], revision: 0 });
  const [stayLoadError, setStayLoadError] = useState('');
  const [stayReload, setStayReload] = useState(0);
  const [logistics, setLogistics] = useState<TripLogistics>({ tickets: [], days: [] });
  const [logisticsError, setLogisticsError] = useState('');
  const [logisticsReload, setLogisticsReload] = useState(0);
  const [confirmReplan, setConfirmReplan] = useState(false);
  useEffect(() => {
    const controller = { active: true };
    setLogistics({ tickets: [], days: [] });
    api
      .getLogistics(trip.id)
      .then((value) => {
        if (controller.active) {
          setLogistics(value);
          setLogisticsError('');
        }
      })
      .catch(() => {
        if (controller.active) setLogisticsError('交通票与出发约束读取失败，请重新读取。');
      });
    return () => {
      controller.active = false;
    };
  }, [api, trip.id, trip.revision, stayList.revision, logisticsReload]);
  useEffect(() => {
    let active = true;
    api
      .listStays(trip.id)
      .then((value) => {
        if (active) {
          setStayList(value);
          setStayLoadError('');
        }
      })
      .catch(() => {
        if (active) setStayLoadError('住宿读取失败，请重新读取后再保存。');
      });
    return () => {
      active = false;
    };
  }, [api, trip.id, stayReload]);
  const [visited, setVisited] = useState<Set<string>>(() => new Set());
  const [footprintOverview, setFootprintOverview] = useState<TripFootprintsOverview | null>(null);
  const [footprintLines, setFootprintLines] = useState<string[] | null>(null);
  const [footprintError, setFootprintError] = useState('');
  const [footprintBusy, setFootprintBusy] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedLeg, setSelectedLeg] = useState<string | null>(null);
  const [draft, setDraft] = useState<LocalDay[] | null>(null);
  const [durations, setDurations] = useState<Record<string, number>>({});
  const [actionSaving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saved, setSaved] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [pendingPlaceIds, setPendingPlaceIds] = useState<string[]>();
  const verification = useTripVerification(
    trip,
    api,
    `${stayList.revision}:${logisticsReload}`,
    pendingPlaceIds,
  );
  const saving = actionSaving || verification.applying;
  const [bookings, setBookings] = useState<Record<string, BookingStatus>>({});
  const [addition, setAddition] = useState<{ date: string; activity?: TripActivity } | null>(null);
  const [deletion, setDeletion] = useState<{
    kind: 'activity' | 'scenic';
    id: string;
    title: string;
  } | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const deletionDialog = useRef<HTMLDialogElement>(null);
  const activityCard = useRef<HTMLElement>(null);
  useEffect(() => {
    if (deletion && !deletionDialog.current?.open) deletionDialog.current?.showModal();
    else if (!deletion) deletionDialog.current?.close();
  }, [deletion]);
  useEffect(() => {
    const card = activityCard.current;
    card?.focus({ preventScroll: true });
    if (card && getComputedStyle(card).getPropertyValue('--trip-inline-card').trim() === '1')
      card.scrollIntoView({ block: 'start' });
  }, [selected]);

  // 勾选“去过”和预约状态都存在服务端 trip_state，换设备也能看到；
  // 读取失败时降级为空并在界面上提示，不再静默丢数据。
  useEffect(() => {
    let active = true;
    getState(trip.id)
      .then((state) => {
        if (!active) return;
        setVisited(new Set(state.visited));
        setBookings(state.bookings);
      })
      .catch(() => {
        if (active) setProgressError('行程状态读取失败，勾选可能不会保存，请刷新重试。');
      });
    return () => {
      active = false;
    };
  }, [getState, trip.id]);

  const agenda = useRef<HTMLElement>(null);
  const mapPane = useRef<HTMLElement>(null);
  const dateTrack = useRef<HTMLElement>(null);
  useEffect(() => {
    const track = dateTrack.current;
    const active = track?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!track || !active) return;
    const trackBounds = track.getBoundingClientRect();
    const activeBounds = active.getBoundingClientRect();
    if (activeBounds.left < trackBounds.left)
      track.scrollLeft -= trackBounds.left - activeBounds.left;
    if (activeBounds.right > trackBounds.right)
      track.scrollLeft += activeBounds.right - trackBounds.right;
  }, [date]);
  const changePreview = useRef<HTMLElement>(null);
  const agendaDays = useRef<HTMLDivElement>(null);
  const logisticsSettings = useRef<HTMLDetailsElement>(null);
  function requestReplan() {
    setToolsOpen(false);
    setConfirmReplan(true);
    setSheetState('expanded');
    window.requestAnimationFrame(() =>
      logisticsSettings.current?.scrollIntoView({ block: 'start' }),
    );
  }
  const stopTrigger = useRef<HTMLButtonElement | null>(null);
  const [routes, setRoutes] = useState<Map<string, RouteResult>>(
    () => new Map(routeCache.current.tripId === trip.id ? routeCache.current.results : []),
  );
  const resolved = useRef(new Map<string, RouteResult>());
  const [editingStop, setEditingStop] = useState<string | null>(null);
  const transportMode = trip.planningInput.transportMode;
  const legModesKey = `travel:trip-leg-modes:${trip.id}`;
  const [legModes, setLegModes] = useState(() => readLegModes(legModesKey));

  function changeLegMode(
    leg: ReturnType<typeof buildDays>[number]['legs'][number],
    mode: BPlaces.RouteMode,
  ) {
    const next = new Map(legModes);
    if (mode === transportMode) next.delete(leg.id);
    else next.set(leg.id, mode);
    setLegModes(next);
    setSelectedLeg((current) =>
      current === leg.key ? routeLegKey(mode, leg.from, leg.to) : current,
    );
    try {
      localStorage.setItem(legModesKey, JSON.stringify(Object.fromEntries(next)));
    } catch {
      // Keep the current selection available for this visit.
    }
  }

  const originalOrder = useMemo(() => savedOrder(trip), [trip]);
  const originalDays = useMemo(
    () =>
      buildDays(trip, places, originalOrder, undefined, transportMode, logistics.days, legModes),
    [trip, places, originalOrder, transportMode, logistics.days, legModes],
  );
  const placeNames = useMemo(
    () =>
      new Map([
        ...places.map((place) => [place.id, place.name] as const),
        ...(trip.activities ?? []).map((item) => [item.id, item.title] as const),
      ]),
    [places, trip.activities],
  );
  const changedDays = useMemo(
    () =>
      new Set(
        draft
          ?.filter(
            (day, index) =>
              day.placeIds.length !== originalOrder[index]?.placeIds.length ||
              day.placeIds.some(
                (placeId, position) =>
                  placeId !== originalOrder[index]?.placeIds[position] ||
                  durations[placeId] !== undefined,
              ),
          )
          .map((day) => day.date),
      ),
    [draft, originalOrder, durations],
  );
  const draftPreview = useMemo(() => {
    if (!draft || !changedDays.size) return null;
    try {
      return previewScheduleChanges(trip, places, draft, changedDays, durations);
    } catch {
      return null;
    }
  }, [changedDays, draft, durations, places, trip]);
  const days = useMemo(
    () =>
      draft
        ? buildDays(
            trip,
            places,
            draft,
            draftPreview?.days,
            transportMode,
            logistics.days,
            legModes,
          )
        : originalDays,
    [trip, places, draft, draftPreview, originalDays, transportMode, logistics.days, legModes],
  );
  const itemsByPlace = useMemo(
    () =>
      new Map(
        days.flatMap((day) =>
          (!draftPreview || draftPreview.unassigned.length
            ? day.stops.filter((stop) => stop.activity || !changedDays.has(day.date))
            : day.stops
          ).map((item) => [item.placeId, item]),
        ),
      ),
    [changedDays, draftPreview, days],
  );
  const conflicts = useMemo(
    () =>
      new Map(
        days.flatMap((day) =>
          day.stops.map(({ placeId }) => {
            const hours = getBeijingVisitInfo(placeId)?.hours;
            const timing = itemsByPlace.get(placeId);
            return [
              placeId,
              hours && timing
                ? visitConflicts(hours, day.date, timing.startTime, timing.durationMinutes)
                : [],
            ];
          }),
        ),
      ),
    [days, itemsByPlace],
  );
  const adjustments = useMemo(() => {
    const result = new Map<string, ScheduleDay>();
    if (draft || logisticsError) return result;
    for (const day of trip.days) {
      const context = logistics.days.find((d) => d.date === day.date);
      if (
        !context ||
        (!context.conflicts.length && !day.items.some((i) => conflicts.get(i.placeId)?.length))
      )
        continue;
      const fixed = repairDay(
        day,
        trip.activities,
        context,
        paceSettings[trip.planningInput.pace].rest,
        (id, start, duration) => {
          const hours = getBeijingVisitInfo(id)?.hours;
          return !hours || !visitConflicts(hours, day.date, start, duration).length;
        },
      );
      if (fixed) result.set(day.date, fixed);
    }
    return result;
  }, [trip, logistics, draft, conflicts, logisticsError]);
  async function applyDayTimes(day: ScheduleDay) {
    if (saving || draft || editDisabled || logisticsError) return;
    setSaving(true);
    setSaved(false);
    setSaveError('');
    try {
      await onSaveSchedule(trip.days.map((d) => (d.date === day.date ? day : d)));
      setSaved(true);
    } catch (error) {
      setSaveError(tripErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }
  const visibleDays = useMemo(
    () => (date ? days.filter((day) => day.date === date) : days),
    [days, date],
  );
  const visibleLegs = useMemo(() => visibleDays.flatMap((day) => day.legs), [visibleDays]);
  const queryLegs = useMemo(
    () =>
      changedDays.size
        ? [
            ...new Map(
              [
                ...visibleLegs,
                ...[...days, ...originalDays].flatMap((day) =>
                  changedDays.has(day.date) ? day.legs : [],
                ),
              ].map((leg) => [leg.key, leg]),
            ).values(),
          ]
        : visibleLegs,
    [changedDays, days, originalDays, visibleLegs],
  );
  const { cityId } = trip.planningInput;

  useEffect(() => {
    if (!previewRoute || !queryLegs.length) return;
    if (routeCache.current.tripId !== trip.id)
      routeCache.current = { tripId: trip.id, results: new Map() };
    const cache = routeCache.current.results;
    const controller = new AbortController();
    async function loadRoutes(preview: NonNullable<TripDraftApi['previewRoute']>) {
      for (const leg of queryLegs) {
        if (controller.signal.aborted) return;
        if (cache.has(leg.key) || resolved.current.has(leg.key)) continue;
        const from = leg.from.place?.coordinates;
        const to = leg.to.place?.coordinates;
        let route: RouteResult = 'unavailable';
        if (from && to) {
          try {
            route = await preview({ from, to, cityId, transportMode: leg.mode }, controller.signal);
          } catch {
            // 其他路段仍可以显示。
          }
        }
        if (controller.signal.aborted) return;
        if (route !== 'unavailable' && route.source === 'provider' && route.paths?.length)
          cache.set(leg.key, route);
        resolved.current.set(leg.key, route);
        setRoutes((current) => new Map(current).set(leg.key, route));
        if (from && to) await new Promise((resolve) => setTimeout(resolve, 350));
      }
    }
    void loadRoutes(previewRoute);
    return () => controller.abort();
  }, [attempt, queryLegs, previewRoute, routeCache, trip.id, cityId]);

  const displayedStopsByDay = useMemo(() => {
    const completionOrder = new Map(Array.from(visited, (key, index) => [key, index]));
    return new Map(
      visibleDays.map((day) => {
        const stops = day.stops.map((stop, index) => ({ stop, index }));
        if (!draft)
          stops.sort(
            (a, b) =>
              (completionOrder.get(`${day.date}:${a.stop.placeId}`) ?? -1) -
              (completionOrder.get(`${day.date}:${b.stop.placeId}`) ?? -1),
          );
        return [
          day.date,
          stops.map((entry, position) => ({
            ...entry,
            number: day.stops[0]!.number + position,
          })),
        ];
      }),
    );
  }, [draft, visibleDays, visited]);

  const pins = useMemo(
    () =>
      visibleDays.flatMap(({ color, date }) =>
        (displayedStopsByDay.get(date) ?? []).flatMap(({ stop: { place }, number }): TripPin[] =>
          place?.coordinates
            ? [
                {
                  id: place.id,
                  number,
                  label: place.name,
                  position: [place.coordinates.longitude, place.coordinates.latitude],
                  color,
                },
              ]
            : [],
        ),
      ),
    [displayedStopsByDay, visibleDays],
  );
  const mapPins = useMemo(
    () => [
      ...pins,
      ...stayList.items
        .filter(
          (stay) =>
            stay.location &&
            (!date ||
              stayForNight(stay, date) ||
              logistics.days.some((day) => day.date === date && day.origin?.id === stay.id)),
        )
        .map((stay) => ({
          id: `trip-stay:${stay.id}`,
          number: 0,
          label: `住宿 · ${stay.name}`,
          position: [stay.location!.longitude, stay.location!.latitude] as [number, number],
          color: '#574f83',
          kind: 'stay' as const,
        })),
    ],
    [pins, stayList, date, logistics.days],
  );
  const lines = useMemo(
    () =>
      visibleDays.flatMap(({ color, legs }) =>
        legs
          .filter(({ key }) => !selectedLeg || key === selectedLeg)
          .flatMap(({ key }) => {
            const route = routes.get(key);
            return route &&
              route !== 'unavailable' &&
              route.source === 'provider' &&
              route.paths?.length
              ? [{ id: key, color, paths: route.paths }]
              : [];
          }),
      ),
    [visibleDays, routes, selectedLeg],
  );
  const availableLegs = queryLegs.filter(
    (leg) => leg.from.place?.coordinates && leg.to.place?.coordinates,
  );
  const pending = previewRoute ? availableLegs.filter(({ key }) => !routes.has(key)).length : 0;
  const incomplete = previewRoute
    ? availableLegs.filter(({ key }) => {
        const route = routes.get(key);
        return route && (route === 'unavailable' || !route.paths?.length);
      })
    : [];
  function expandDay(dayDate: string) {
    setExpandedDays((current) => (current.has(dayDate) ? current : new Set(current).add(dayDate)));
  }
  function toggleDay(dayDate: string) {
    setExpandedDays((current) => {
      const next = new Set(current);
      if (next.has(dayDate)) next.delete(dayDate);
      else next.add(dayDate);
      return next;
    });
  }
  function showDay(nextDate: string | null) {
    agendaDays.current?.scrollTo({ top: 0 });
    setDate(nextDate);
    if (nextDate) expandDay(nextDate);
    setSelected(null);
    setSelectedLeg(null);
  }
  async function changeVisited(date: string, placeId: string, complete: boolean) {
    if (progressSaving) return;
    const key = `${date}:${placeId}`;
    const next = new Set(visited);
    if (complete) next.add(key);
    else next.delete(key);
    setProgressSaving(true);
    setVisited(next);
    setProgressError('');
    try {
      const state = await saveState(trip.id, { visited: [...next] });
      setVisited(new Set(state.visited));
    } catch {
      setVisited(visited);
      setProgressError('游览进度保存失败，请检查网络后重试。');
    } finally {
      setProgressSaving(false);
    }
  }

  // 打开行程时读一次关联状态，用于显示“已关联 N/M”；失败不打扰用户，点击按钮时还会再请求。
  useEffect(() => {
    if (trip.status !== 'planned') return;
    let active = true;
    void api
      .getFootprintLinks(trip.id)
      .then((value) => {
        if (active) setFootprintOverview(value);
      })
      .catch(() => {
        if (active) setFootprintOverview(null);
      });
    return () => {
      active = false;
    };
  }, [api, trip.id, trip.status]);

  async function linkFootprints() {
    if (footprintBusy) return;
    setFootprintBusy(true);
    setFootprintError('');
    setFootprintLines(null);
    try {
      const result = await api.syncFootprints(trip.id);
      setFootprintOverview(result);
      setFootprintLines(syncSummary(result));
    } catch (error) {
      if (error instanceof TripApiError && error.status === 404) {
        setFootprintError('无法关联：行程不存在或已被删除；若行程仍在，请确认后端已更新。');
      } else if (error instanceof TripApiError && error.status === 422) {
        setFootprintError('请先完成行程规划，再关联足迹。');
      } else {
        setFootprintError(tripErrorMessage(error));
      }
    } finally {
      setFootprintBusy(false);
    }
  }
  const focusStop = useCallback((id: string, trigger?: HTMLButtonElement) => {
    if (!id.startsWith('trip-stay:') && trigger) stopTrigger.current = trigger;
    setSheetState('collapsed');
    setSelected(id);
    setSelectedLeg(null);
  }, []);
  const focusLeg = useCallback((id: string) => {
    setSheetState('collapsed');
    setSelectedLeg(id);
    setSelected(null);
  }, []);
  const visibleStops = useMemo(
    () =>
      visibleDays.flatMap((day) =>
        day.stops.flatMap((stop) =>
          stop.place
            ? [
                {
                  place: stop.place,
                  activity: stop.activity,
                  date: day.date,
                  dayNumber: day.number,
                  startTime: itemsByPlace.get(stop.placeId)?.startTime,
                  durationMinutes:
                    itemsByPlace.get(stop.placeId)?.durationMinutes ?? stop.durationMinutes,
                },
              ]
            : [],
        ),
      ),
    [itemsByPlace, visibleDays],
  );
  const activeStopIndex = visibleStops.findIndex(({ place }) => place.id === selected);
  const activeStop = visibleStops[activeStopIndex];
  const activePlace = activeStop?.place;
  const activeDay = days.find((day) => day.date === activeStop?.date);
  const activeDayIndex =
    activeDay?.stops.findIndex((stop) => stop.placeId === activePlace?.id) ?? -1;
  const arrivalLeg = activeDay?.legs.find((leg) => leg.to.placeId === activePlace?.id);
  const previousPlace = arrivalLeg?.from.place;
  const nextPlace = activeDay?.stops[activeDayIndex + 1]?.place;
  const activeStay =
    stayList.items.find((stay) => `trip-stay:${stay.id}` === selected)?.location ?? null;
  function locateStay(id: string) {
    showDay(null);
    setSelected(`trip-stay:${id}`);
    setSelectedLeg(null);
    setSheetState('collapsed');
  }
  const activeActivity = activeStop?.activity;
  const activityTravelWarnings = activeActivity
    ? visibleLegs.flatMap((leg) => {
        if (leg.from.placeId !== activeActivity.id && leg.to.placeId !== activeActivity.id)
          return [];
        const route = routes.get(leg.key);
        if (!route || route === 'unavailable') return [];
        const gap =
          scheduleMinutes(leg.to.startTime) -
          scheduleMinutes(leg.from.startTime) -
          leg.from.durationMinutes;
        return gap < route.durationMinutes
          ? [
              `${leg.to.placeId === activeActivity.id ? '前一站到活动' : '活动到下一站'}约需 ${route.durationMinutes} 分钟，当前只预留 ${Math.max(0, gap)} 分钟，请调整时间。`,
            ]
          : [];
      })
    : [];
  const activeBookingKey = activeStop && `${activeStop.date}:${activeStop.place.id}`;
  const activeLeg = visibleLegs.find((leg) => leg.key === selectedLeg);
  const activeRoute = activeLeg && routes.get(activeLeg.key);
  const legDirections =
    activeLeg?.from.place && activeLeg.to.place
      ? navigationUrl(activeLeg.to.place, activeLeg.mode, activeLeg.from.place)
      : null;

  const activeStopDate = activeStop?.date;
  useEffect(() => {
    if (!activeStopDate) return;
    setExpandedDays((current) =>
      current.has(activeStopDate) ? current : new Set(current).add(activeStopDate),
    );
  }, [activeStopDate, selected]);

  useEffect(() => {
    const list = agendaDays.current;
    if (!selected || !list || list.scrollHeight <= list.clientHeight) return;
    const stop = list.querySelector(`button[data-place-id="${CSS.escape(selected)}"]`);
    if (!stop) return;
    const listBounds = list.getBoundingClientRect();
    const bounds = stop.getBoundingClientRect();
    if (bounds.bottom > listBounds.bottom) list.scrollTop += bounds.bottom - listBounds.bottom;
    if (bounds.top < listBounds.top) list.scrollTop += bounds.top - listBounds.top;
  }, [selected, expandedDays]);

  function closePlace() {
    setSelected(null);
    const trigger = stopTrigger.current;
    if (trigger?.isConnected) {
      trigger.focus();
    } else {
      agenda.current?.focus();
    }
  }
  const summary = summarizeRoutes(visibleLegs, routes);

  const comparing = visibleDays.some((day) => changedDays.has(day.date));
  const originalVisibleLegs = originalDays
    .filter((day) => !date || day.date === date)
    .flatMap((day) => day.legs);
  const previous = comparing ? summarizeRoutes(originalVisibleLegs, routes) : null;
  const difference =
    previous && canCompareRoutes(previous) && canCompareRoutes(summary)
      ? summary.minutes - previous.minutes
      : null;
  const differenceText =
    difference === 0
      ? '交通耗时相同'
      : difference !== null
        ? `${difference > 0 ? '增加' : '节省'}约 ${Math.abs(difference)} 分钟`
        : previous?.pending || summary.pending
          ? '正在查询对比路线…'
          : '部分路段缺少高德耗时，暂无法比较';

  function moveStop(id: string, direction: -1 | 1, day: string) {
    setDraft((current) => reorderPlace(current ?? originalOrder, id, direction));
    if (date !== null && date !== day) showDay(day);
    setSaved(false);
    setSaveError('');
  }

  function reorderStop(id: string, target: string, day: string) {
    if (id === target) return;
    setSheetState('expanded');
    setDraft((current) =>
      (current ?? originalOrder).map((entry) => {
        if (entry.date !== day) return entry;
        const source = entry.placeIds.indexOf(id);
        const index = entry.placeIds.indexOf(target);
        if (source === -1 || index === -1) return entry;
        const placeIds = [...entry.placeIds];
        placeIds.splice(source, 1);
        placeIds.splice(index, 0, id);
        return { ...entry, placeIds };
      }),
    );
    setSaved(false);
    setSaveError('');
  }

  function moveToDay(id: string, nextDate: string) {
    setDraft((current) => movePlace(current ?? originalOrder, id, nextDate));
    setDate(null);
    expandDay(nextDate);
    setSelectedLeg(null);
    setSaved(false);
    setSaveError('');
  }

  function changeDuration(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    const form = event.currentTarget;
    const hours = form.elements.namedItem('hours') as HTMLInputElement;
    const minutes = form.elements.namedItem('minutes') as HTMLInputElement;
    const duration = hours.valueAsNumber * 60 + minutes.valueAsNumber;
    if (!Number.isInteger(duration) || duration < 1 || duration > 600) {
      minutes.setCustomValidity('请输入 1 分钟至 10 小时的游览时间。');
      minutes.reportValidity();
      return;
    }
    setDurations((current) => ({ ...current, [id]: duration }));
    setSaved(false);
    setSaveError('');
  }

  function changeBooking(key: string, status: BookingStatus | '') {
    const next = { ...bookings };
    if (status) next[key] = status;
    else delete next[key];
    setBookings(next);
    void saveState(trip.id, { bookings: next }).catch(() => {
      setSaveError('预约状态保存失败，请检查网络后重试。');
    });
  }

  const previewError =
    changedDays.size && (!draftPreview || draftPreview.unassigned.length > 0)
      ? draftPreview
        ? `当前日期或路线无法安排：${draftPreview.unassigned.map((id) => placeNames.get(id) ?? id).join('、')}。请调整日期或顺序。`
        : '暂时无法生成时间预览，请检查景点目录或取消调整。'
      : draftPreview?.activityConflicts.length
        ? `调整后的景点时间与活动冲突：${draftPreview.activityConflicts.map((id) => placeNames.get(id) ?? id).join('、')}。请取消调整或先修改活动时间。`
        : '';
  const canSave =
    !saving &&
    !editDisabled &&
    draftPreview &&
    !draftPreview.unassigned.length &&
    !draftPreview.activityConflicts.length;

  function cancelOrder() {
    setDraft(null);
    setDurations({});
    setSelectedLeg(null);
    setSaveError('');
    if (date && selected) showDay(null);
  }

  async function saveOrder() {
    if (!canSave || !draftPreview) return;
    setSaving(true);
    setSaveError('');
    try {
      await onSaveSchedule(draftPreview.days);
      setDraft(null);
      setDurations({});
      setSaved(true);
    } catch (error) {
      setSaveError(tripErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }
  async function deleteStop() {
    if (!deletion || saving) return;
    setSaving(true);
    setDeleteError('');
    try {
      const updated =
        deletion.kind === 'activity'
          ? await api.removeActivity(trip.id, trip.revision, deletion.id)
          : await api.removeScenic(trip.id, trip.revision, deletion.id);
      onMutated(updated);
      setDeletion(null);
      setSelected(null);
      setSelectedLeg(null);
      setSaved(true);
    } catch (failure) {
      setDeleteError(tripErrorMessage(failure));
    } finally {
      setSaving(false);
    }
  }

  async function saveDayStart(event: FormEvent<HTMLFormElement>, dayDate: string) {
    event.preventDefault();
    if (saving || draft || editDisabled) return;
    const startTime = String(new FormData(event.currentTarget).get('startTime') ?? '');
    setSaving(true);
    setSaveError('');
    setSaved(false);
    try {
      await onSaveSchedule(changeDayStart(trip, dayDate, startTime));
      setSaved(true);
    } catch (error) {
      setSaveError(tripErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }
  const freeMode = trip.planningInput.scheduleMode === 'free';
  async function toggleFreeMode() {
    if (saving || draft || editDisabled) return;
    setSaving(true);
    setSaveError('');
    setSaved(false);
    try {
      onMutated(
        await api.update(trip.id, {
          expectedRevision: trip.revision,
          planningInput: { scheduleMode: freeMode ? 'auto' : 'free' },
        }),
      );
      setSaved(true);
    } catch (error) {
      setSaveError(tripErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }
  async function saveStopDuration(dayDate: string, placeId: string, value: string) {
    if (saving || draft || editDisabled) return;
    const duration = Number(value);
    if (duration === itemsByPlace.get(placeId)?.durationMinutes) return;
    setSaving(true);
    setSaveError('');
    setSaved(false);
    try {
      await onSaveSchedule(changeStopDuration(trip, dayDate, placeId, duration));
      setSaved(true);
    } catch (error) {
      setSaveError(tripErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }
  async function replanJourney() {
    if (saving || draft || editDisabled) return;
    setSaving(true);
    setSaveError('');
    setSaved(false);
    try {
      const updated = await verification.apply();
      refreshPlannedTrip(updated);
      setPendingPlaceIds(undefined);
      setSaved(true);
      setConfirmReplan(false);
      setSelectedLeg(null);
      setSelected(null);
    } catch (error) {
      setSaveError(tripErrorMessage(error));
    } finally {
      setSaving(false);
    }
  }
  function refreshPlannedTrip(updated: Trip) {
    routeCache.current.results.clear();
    resolved.current.clear();
    setRoutes(new Map());
    setAttempt((value) => value + 1);
    setSelectedLeg(null);
    setSelected(null);
    setSaveError('');
    onMutated(updated);
  }

  const overview = !date && !draft && days.length > 1;
  const missingHotels = logistics.days.filter((day) => !day.origin?.location).length;
  const sheetHeights = sheetHeightsFor(layoutHeight);
  function sheetHandleDown(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !event.isPrimary) return;
    if ((event.target as HTMLElement).closest('button, input, a, select')) return;
    const sheet = agenda.current;
    if (!sheet) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    sheetPointer.current = {
      startY: event.clientY,
      startHeight: sheet.getBoundingClientRect().height,
      startedAt: performance.now(),
    };
    suppressSheetClick.current = false;
    setSheetDragging(true);
    setSheetDragHeight(sheet.getBoundingClientRect().height);
  }
  function sheetHandleMove(event: React.PointerEvent<HTMLDivElement>) {
    const pointer = sheetPointer.current;
    if (!pointer) return;
    const distance = pointer.startY - event.clientY;
    if (Math.abs(distance) > 8) suppressSheetClick.current = true;
    setSheetDragHeight(
      Math.max(
        sheetHeights.collapsed,
        Math.min(sheetHeights.expanded, pointer.startHeight + distance),
      ),
    );
  }
  function sheetHandleUp(event: React.PointerEvent<HTMLDivElement>) {
    const pointer = sheetPointer.current;
    sheetPointer.current = null;
    if (!pointer) return;
    const distance = pointer.startY - event.clientY;
    const velocity = distance / Math.max(performance.now() - pointer.startedAt, 1);
    suppressSheetClick.current = Math.abs(distance) > 8;
    setSheetState(snapSheet(sheetState, distance, velocity, pointer.startHeight, sheetHeights));
    setSheetDragging(false);
    setSheetDragHeight(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }
  function cancelSheetDrag() {
    if (!sheetPointer.current) return;
    sheetPointer.current = null;
    suppressSheetClick.current = true;
    setSheetDragging(false);
    setSheetDragHeight(null);
  }
  function cycleSheet() {
    if (suppressSheetClick.current) {
      suppressSheetClick.current = false;
      return;
    }
    setSheetState((current) => (current === 'collapsed' ? 'expanded' : 'collapsed'));
  }
  return (
    <div className={`trip-detail-layout${toolsOpen ? ' has-tools' : ''}`} ref={layout}>
      {adjustDate && (
        <TripScenicAdjustment
          trip={trip}
          places={places}
          date={adjustDate}
          hotel={logistics.days.find((day) => day.date === adjustDate)?.origin}
          initialPlaceIds={pendingPlaceIds}
          onPrepare={setPendingPlaceIds}
          ready={verification.ready}
          verificationMessage={verification.message}
          onStart={async () => {
            const updated = await verification.apply();
            refreshPlannedTrip(updated);
            setPendingPlaceIds(undefined);
            setSaved(true);
          }}
          onClose={() => {
            setAdjustDate(null);
            setPendingPlaceIds(undefined);
          }}
        />
      )}
      {addition && (
        <TripAddDialog
          trip={trip}
          places={places}
          api={api}
          initialDate={addition.date}
          activity={addition.activity}
          onClose={() => setAddition(null)}
          onSaved={(updated, selectedId) => {
            onMutated(updated);
            setAddition(null);
            setSelected(selectedId || null);
            setSelectedLeg(null);
            if (selectedId) {
              const savedDate =
                updated.activities?.find(({ id }) => id === selectedId)?.date ??
                updated.days.find(({ items }) =>
                  items.some(({ placeId }) => placeId === selectedId),
                )?.date;
              if (savedDate) {
                expandDay(savedDate);
                if (date) setDate(savedDate);
              }
            }
            setSaved(true);
          }}
        />
      )}
      <dialog
        className="trip-delete-stop-dialog"
        ref={deletionDialog}
        aria-labelledby="trip-delete-stop-title"
        aria-describedby="trip-delete-stop-description"
        onCancel={(event) => {
          event.preventDefault();
          if (!saving) setDeletion(null);
        }}
      >
        <h2 id="trip-delete-stop-title">移除{deletion?.kind === 'activity' ? '活动' : '景点'}？</h2>
        <p id="trip-delete-stop-description">将从行程中移除“{deletion?.title}”。</p>
        {deleteError && (
          <p className="trip-add-error" role="alert">
            {deleteError}
          </p>
        )}
        <footer>
          <button type="button" disabled={saving} onClick={() => setDeletion(null)}>
            取消
          </button>
          <button type="button" disabled={saving} onClick={() => void deleteStop()}>
            {saving ? '正在移除…' : '确认移除'}
          </button>
        </footer>
      </dialog>
      <section
        className={`trip-detail-agenda sheet-${sheetState}${sheetDragging ? ' is-dragging' : ''}`}
        aria-label="每日行程"
        ref={agenda}
        tabIndex={-1}
        style={{ height: `${sheetDragHeight ?? sheetHeights[sheetState]}px` }}
      >
        <div
          className="trip-sheet-grip"
          onPointerDown={sheetHandleDown}
          onPointerMove={sheetHandleMove}
          onPointerUp={sheetHandleUp}
          onPointerCancel={cancelSheetDrag}
          onLostPointerCapture={cancelSheetDrag}
          onClick={(event) => {
            if (!(event.target as HTMLElement).closest('button')) cycleSheet();
          }}
        >
          <div
            className="trip-sheet-handle"
            role="button"
            tabIndex={0}
            aria-label="拖动查看每日行程"
            aria-expanded={sheetState !== 'collapsed'}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                cycleSheet();
              }
            }}
          >
            <span aria-hidden="true" />
          </div>
          <header className="trip-detail-section-header">
            <div>
              <h2>
                {overview
                  ? '行程概览'
                  : draft
                    ? '调整行程'
                    : '第 ' + (visibleDays[0]?.number ?? 1) + ' 天'}
              </h2>
              <p className="trip-sheet-summary">
                {date ? date.slice(5).replace('-', '/') : days.length + ' 天'} ·{' '}
                {visibleDays.reduce((total, day) => total + day.stops.length, 0)} 个地点
                {!draft && summary.minutes > 0 && summary.known === summary.count && (
                  <span>
                    {' '}
                    · 交通{summary.estimates ? '估算' : '约'}{' '}
                    {Math.floor(summary.minutes / 60) || ''}
                    {summary.minutes >= 60 ? '小时' : ''}
                    {summary.minutes % 60 ? (summary.minutes % 60) + '分' : ''}
                  </span>
                )}
              </p>
            </div>
            <div className="trip-sheet-actions">
              <button
                type="button"
                aria-expanded={sheetState !== 'collapsed'}
                onClick={() => setSheetState(sheetState === 'collapsed' ? 'expanded' : 'collapsed')}
              >
                {sheetState === 'collapsed' ? '查看列表' : '查看地图'}
              </button>
            </div>
          </header>
        </div>
        <div
          className="trip-agenda-days"
          data-single={!overview && !draft}
          ref={agendaDays}
          inert={sheetState === 'collapsed'}
        >
          {overview && (
            <section className="voyage-overview" aria-label="每日路线">
              {days.map((day) => {
                const image = dayPhoto(
                  cityCode,
                  day.stops.map((stop) => stop.place?.name),
                );
                return (
                  <button
                    type="button"
                    key={day.date}
                    onClick={() => {
                      showDay(day.date);
                      agendaDays.current?.scrollTo({ top: 0 });
                    }}
                  >
                    {image && <img className="day-photo" loading="lazy" src={image} alt="" />}
                    <strong>
                      <i style={{ background: day.color }} />第 {day.number} 天
                    </strong>
                    <time dateTime={day.date}>{day.date.slice(5).replace('-', '/')} ›</time>
                    <span>
                      {day.stops.map((stop) => stop.place?.name || '地点待确认').join(' → ') ||
                        '暂未安排地点'}
                    </span>
                    {adjustments.has(day.date) ? (
                      <small>有可用的时间调整建议 ›</small>
                    ) : logistics.days.find((d) => d.date === day.date)?.conflicts.length ? (
                      <small>时间冲突，查看安排</small>
                    ) : null}
                  </button>
                );
              })}
            </section>
          )}
          <div
            className="trip-order-controls"
            data-editing={Boolean(draft)}
            inert={sheetState === 'collapsed'}
          >
            {draft ? (
              <>
                <button type="button" onClick={cancelOrder} disabled={saving}>
                  取消
                </button>
                <button
                  type="button"
                  className="workspace-primary"
                  onClick={() => void saveOrder()}
                  disabled={!canSave}
                >
                  {saving ? '正在保存…' : '保存安排'}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setAddition({ date: date ?? visibleDays[0]!.date })}
                  disabled={editDisabled || saving || !visibleDays.length}
                >
                  <span aria-hidden="true">＋ </span>添加
                </button>
                <button disabled={editDisabled || saving} type="button" onClick={onEditPlanning}>
                  规划条件
                </button>
                <button
                  className="trip-order-toggle"
                  type="button"
                  disabled={
                    editDisabled ||
                    saving ||
                    originalOrder.every((day) => day.placeIds.length === 0)
                  }
                  onClick={() => {
                    setDraft(originalOrder);
                    setExpandedDays(new Set(visibleDays.map((day) => day.date)));
                    setEditingStop(null);
                    setSheetState('expanded');
                    setSaved(false);
                  }}
                >
                  调整行程
                </button>
              </>
            )}
            {saved && <span role="status">已保存新安排</span>}
          </div>
          {previewError && (
            <p className="workspace-error trip-order-error" role="status">
              {previewError}
            </p>
          )}
          {saveError && (
            <p className="workspace-error trip-order-error" role="alert">
              {saveError}
            </p>
          )}
          {progressError && (
            <p className="workspace-error trip-order-error" role="alert">
              {progressError}
            </p>
          )}
          {previewRoute && !overview && (draft || previous) && (
            <div className="trip-traffic-summary" aria-label="站间交通汇总" aria-live="polite">
              <div className="trip-traffic-total">
                <strong>{date ? '当天交通' : '行程交通'}</strong>
                <span>
                  {formatRouteSummary(summary, legModes.size ? undefined : transportMode)}
                </span>
              </div>
              {previous && (
                <div className="trip-route-comparison" aria-label="调序前后对比">
                  <span>
                    <small>调整前</small>{' '}
                    {formatRouteSummary(previous, legModes.size ? undefined : transportMode)}
                  </span>
                  <span>
                    <small>调整后</small>{' '}
                    {formatRouteSummary(summary, legModes.size ? undefined : transportMode)}
                  </span>
                  <strong
                    data-change={
                      difference === null || difference === 0
                        ? 'neutral'
                        : difference > 0
                          ? 'longer'
                          : 'shorter'
                    }
                  >
                    {differenceText}
                  </strong>
                </div>
              )}
            </div>
          )}
          {changedDays.size > 0 && (
            <section
              className="trip-change-preview"
              aria-label="受影响日期"
              ref={changePreview}
              tabIndex={-1}
            >
              <strong>调整预览</strong>
              {days
                .filter((day) => changedDays.has(day.date))
                .map((day) => {
                  const original = originalDays[day.number - 1]!;
                  const nextSchedule = draftPreview?.days[day.number - 1];
                  return (
                    <div key={day.date}>
                      <button
                        className="trip-text-button"
                        type="button"
                        onClick={() => showDay(day.date)}
                      >
                        第 {day.number} 天 · {day.date}
                      </button>
                      <span>
                        {original.stops.length} 站 → {day.stops.length} 站
                      </span>
                      <span>
                        {scheduleWindow(trip.days[day.number - 1])} →{' '}
                        {nextSchedule?.items.length === day.stops.length
                          ? scheduleWindow(nextSchedule)
                          : '时间待调整'}
                      </span>
                      {previewRoute && (
                        <span>
                          {formatRouteSummary(summarizeRoutes(original.legs, routes))}
                          {' → '}
                          {formatRouteSummary(summarizeRoutes(day.legs, routes))}
                        </span>
                      )}
                    </div>
                  );
                })}
              {(previewError || saveError) && (
                <p className="trip-preview-error" role={saveError ? 'alert' : 'status'}>
                  {saveError || previewError}
                </p>
              )}
            </section>
          )}
          {!overview &&
            visibleDays.map((day) => {
              const displayedStops = displayedStopsByDay.get(day.date) ?? [];
              const scenicOrder =
                (draft ?? originalOrder).find((entry) => entry.date === day.date)?.placeIds ?? [];
              const activeScenic = scenicOrder.filter((id) => !visited.has(`${day.date}:${id}`));
              const canReorder = !draft && !editDisabled && !saving && !progressSaving;

              const savedDay = trip.days.find((entry) => entry.date === day.date);
              const context = logistics.days.find((entry) => entry.date === day.date);
              const adjustment = adjustments.get(day.date);
              const issues = [
                ...new Set([
                  ...(context?.conflicts ?? []),
                  ...(savedDay?.items.flatMap((i) => {
                    const warning = conflicts.get(i.placeId)?.[0];
                    return warning
                      ? [(placeNames.get(i.placeId) ?? '景点') + ' · ' + warning.message]
                      : [];
                  }) ?? []),
                ]),
              ];
              const returnLeg = day.returnStop && day.stops.length ? day.legs.at(-1) : undefined;
              const expanded = expandedDays.has(day.date);
              const dayContentId = `trip-day-content-${trip.id}-${day.date}`;
              return (
                <section className="trip-detail-day" key={day.date}>
                  <TripDayTimeline
                    dayExpanded={!draft || expanded}
                    contentId={dayContentId}
                    onExpand={() => expandDay(day.date)}
                    heading={
                      draft ? (
                        <button
                          className="trip-day-button"
                          type="button"
                          aria-expanded={expanded}
                          aria-controls={dayContentId}
                          onClick={() => toggleDay(day.date)}
                        >
                          <span className="trip-day-indicator" aria-hidden="true">
                            {expanded ? (
                              <span className="trip-day-swatch" />
                            ) : (
                              <svg viewBox="0 0 16 16">
                                <path d="m6 4 4 4-4 4" />
                              </svg>
                            )}
                          </span>
                          <span>第 {day.number} 天</span>
                        </button>
                      ) : (
                        <span className="day-route-title">当天路线</span>
                      )
                    }
                    addAction={null}
                    dateLabel={draft ? <time dateTime={day.date}>{day.date.slice(5)}</time> : null}
                    items={
                      day.stops.every(({ placeId }) => itemsByPlace.has(placeId))
                        ? day.stops.map(({ placeId }) => itemsByPlace.get(placeId)!)
                        : []
                    }
                    names={placeNames}
                  >
                    <div className="trip-day-logistics">
                      {logistics.tickets
                        .filter(
                          (ticket) =>
                            ticket.departureAt.slice(0, 10) <= day.date &&
                            ticket.arrivalAt.slice(0, 10) >= day.date,
                        )
                        .map((ticket) => (
                          <div className="trip-day-ticket" key={ticket.id}>
                            <strong>
                              {ticket.type === 'train' ? '火车' : '航班'} {ticket.number}
                            </strong>
                            <br />
                            {ticket.departureStation} → {ticket.arrivalStation}
                            <br />
                            {transportTime(ticket.departureAt)} — {transportTime(ticket.arrivalAt)}
                          </div>
                        ))}
                      {context?.origin && (
                        <div className="day-endpoint">
                          <strong>
                            {context.hotelDepartureTime && !draft
                              ? context.hotelDepartureTime
                              : '酒店'}{' '}
                            出发
                          </strong>
                          {context.origin.location ? (
                            <button type="button" onClick={() => locateStay(context.origin!.id)}>
                              {context.origin.name}
                            </button>
                          ) : (
                            <span>{context.origin.name}</span>
                          )}
                        </div>
                      )}
                      {context && !context.origin && day.stops.length > 0 && (
                        <button
                          type="button"
                          className="voyage-add-stay"
                          onClick={() => openTool('stay')}
                        >
                          ＋ 设置出发酒店
                        </button>
                      )}
                      {context?.warnings
                        .filter(
                          (message) =>
                            !message.startsWith('未安排当天出发酒店') &&
                            !message.startsWith('未安排当晚住宿'),
                        )
                        .map((message) => (
                          <p key={message}>{message}</p>
                        ))}
                      {context && !draft && (issues.length > 0 || adjustment) && (
                        <section
                          className="trip-day-adjustment"
                          aria-label={`第 ${day.number} 天调整建议`}
                        >
                          <h4>{adjustment ? '建议调整时间' : '时间需要调整'}</h4>
                          {issues.length > 0 && <p>{issues[0]}</p>}
                          {issues.length > 1 && (
                            <details>
                              <summary>另有 {issues.length - 1} 项需协调</summary>
                              {issues.slice(1).map((message) => (
                                <p key={message}>{message}</p>
                              ))}
                            </details>
                          )}
                          {adjustment && savedDay ? (
                            <>
                              <p>仅调整时刻 ·{transportNames[transportMode]}</p>
                              <ul className="time-changes">
                                {adjustment.items.map((item, i) =>
                                  item.startTime === savedDay.items[i]?.startTime ? null : (
                                    <li key={item.placeId}>
                                      <span>{placeNames.get(item.placeId) ?? '景点'}</span>
                                      <time>
                                        {savedDay.items[i]?.startTime} →{' '}
                                        <strong>{item.startTime}</strong>
                                      </time>
                                    </li>
                                  ),
                                )}
                              </ul>
                              <button
                                type="button"
                                className="workspace-primary"
                                disabled={saving || editDisabled}
                                onClick={() => void applyDayTimes(adjustment)}
                              >
                                {saving ? '正在保存…' : '应用以上时间'}
                              </button>
                            </>
                          ) : issues.length > 0 ? (
                            <p>
                              {!context.travelComplete
                                ? '有路段尚未核实，请先检查酒店定位或重试路线。'
                                : issues.some((issue) => issue.includes('乘坐时间重叠'))
                                  ? '请先核对两张交通票的日期和时间。'
                                  : '仅调整时刻无法兼顾现有安排，可尝试重新分天或更换景点。'}
                            </p>
                          ) : null}
                        </section>
                      )}
                    </div>

                    {!day.stops.length && <p className="trip-detail-muted">当天未安排景点</p>}
                    <ol data-trip-sort-list>
                      {displayedStops.map(({ stop, number }, displayIndex) => {
                        const leg = day.legs.find((entry) => entry.to.placeId === stop.placeId);
                        const legRoute = leg ? routes.get(leg.key) : undefined;
                        const place = stop.place;
                        const timing = itemsByPlace.get(stop.placeId);
                        const warning = conflicts.get(stop.placeId)?.[0];
                        const booking = bookings[`${day.date}:${stop.placeId}`];
                        const needsBooking = getBeijingVisitInfo(stop.placeId)?.booking
                          .reservationRequired;
                        const completed = visited.has(`${day.date}:${stop.placeId}`);
                        const duration = durations[stop.placeId] ?? stop.durationMinutes;
                        const stopName = place?.name ?? `地点 ${stop.number}`;
                        const scenicIndex = scenicOrder.indexOf(stop.placeId);
                        const activeIndex = activeScenic.indexOf(stop.placeId);
                        const sortable = canReorder && !stop.activity && activeIndex >= 0;
                        return (
                          <li
                            key={stop.placeId}
                            data-trip-sort-item={sortable ? stop.placeId : undefined}
                          >
                            {leg && previewRoute && (
                              <TripLegControls
                                endpoints={
                                  leg.from !== day.origin &&
                                  displayedStops[displayIndex - 1]?.stop.placeId !==
                                    leg.from.placeId
                                    ? `${leg.from.place?.name ?? '上一站'} → ${stopName}`
                                    : undefined
                                }
                                mode={leg.mode}
                                onModeChange={(mode) => changeLegMode(leg, mode)}
                                origin={leg.from.place?.coordinates}
                                destination={place?.coordinates}
                                route={legRoute}
                              >
                                <button
                                  type="button"
                                  className="trip-leg-info"
                                  aria-label={`查看${leg.from.place?.name ?? '上一站'}到${place?.name ?? '本站'}的路线`}
                                  aria-pressed={selectedLeg === leg.key}
                                  onClick={() => {
                                    if (date && date !== day.date) setDate(day.date);
                                    focusLeg(leg.key);
                                  }}
                                >
                                  {leg.from.place?.coordinates && place?.coordinates
                                    ? routeText(legRoute, true)
                                    : '景点缺少坐标'}
                                </button>
                              </TripLegControls>
                            )}
                            <TripSwipeActions
                              label={stopName}
                              disabled={Boolean(draft)}
                              onReorder={
                                sortable
                                  ? (target) => reorderStop(stop.placeId, target, day.date)
                                  : undefined
                              }
                              actions={
                                <>
                                  <TripSwipeButton
                                    action="complete"
                                    label={`${completed ? '取消完成' : '完成'}${stopName}`}
                                    pressed={completed}
                                    disabled={progressSaving}
                                    onClick={() =>
                                      void changeVisited(day.date, stop.placeId, !completed)
                                    }
                                  />
                                  <TripSwipeButton
                                    action="top"
                                    label={`置顶${stopName}`}
                                    disabled={!sortable || activeIndex <= 0}
                                    onClick={() =>
                                      reorderStop(stop.placeId, activeScenic[0]!, day.date)
                                    }
                                  />
                                  <TripSwipeButton
                                    action="bottom"
                                    label={`置底${stopName}`}
                                    disabled={!sortable || activeIndex >= activeScenic.length - 1}
                                    onClick={() =>
                                      reorderStop(
                                        stop.placeId,
                                        activeScenic[activeScenic.length - 1]!,
                                        day.date,
                                      )
                                    }
                                  />
                                  <TripSwipeButton
                                    action="delete"
                                    label={`删除${stopName}`}
                                    disabled={editDisabled || saving}
                                    onClick={() => {
                                      setDeleteError('');
                                      setDeletion({
                                        kind: stop.activity ? 'activity' : 'scenic',
                                        id: stop.placeId,
                                        title: stopName,
                                      });
                                    }}
                                  />
                                </>
                              }
                            >
                              <button
                                className={`trip-stop ${stop.activity ? 'trip-stop-activity' : ''}`}
                                type="button"
                                data-place-id={stop.placeId}
                                data-completed={completed}
                                aria-label={completed ? `${stopName}，已完成` : undefined}
                                aria-pressed={selected === stop.placeId}
                                disabled={!place}
                                onClick={(event) => {
                                  if (date && date !== day.date) setDate(day.date);
                                  focusStop(stop.placeId, event.currentTarget);
                                }}
                              >
                                <TripOrderNumber number={number} completed={completed} />
                                <span className="trip-stop-copy">
                                  <span className="trip-stop-title-row">
                                    <strong>
                                      {stop.activity && (
                                        <span className="trip-stop-kind">活动</span>
                                      )}
                                      <span className="trip-stop-name">
                                        {place?.name ?? '景点资料不可用'}
                                      </span>
                                    </strong>
                                    {(booking || needsBooking) && (
                                      <span className="trip-booking-badge">
                                        {booking ? bookingLabels[booking] : '需预约'}
                                      </span>
                                    )}
                                  </span>
                                  <span className="trip-detail-muted">
                                    {timing
                                      ? `${timing.startTime} · ${stop.activity ? '活动' : '游览'} ${timing.durationMinutes} 分钟`
                                      : '时间待调整'}
                                  </span>
                                  {warning && (
                                    <span className="trip-visit-badge">{warning.label}</span>
                                  )}
                                </span>
                              </button>
                            </TripSwipeActions>
                            {freeMode && !stop.activity && timing && !draft && (
                              <label className="trip-stop-quick-duration">
                                游览
                                <input
                                  key={`${stop.placeId}-${timing.durationMinutes}`}
                                  type="number"
                                  min={15}
                                  max={720}
                                  step={15}
                                  defaultValue={timing.durationMinutes}
                                  aria-label={`${place?.name ?? `地点 ${stop.number}`}游览时长（分钟）`}
                                  disabled={saving || editDisabled}
                                  onClick={(event) => event.stopPropagation()}
                                  onBlur={(event) =>
                                    void saveStopDuration(
                                      day.date,
                                      stop.placeId,
                                      event.currentTarget.value,
                                    )
                                  }
                                />
                                分钟
                              </label>
                            )}
                            {draft && !stop.activity && (
                              <div className="trip-stop-editor">
                                <div className="trip-stop-edit-bar">
                                  <button
                                    type="button"
                                    className="trip-stop-edit-toggle"
                                    disabled={saving}
                                    aria-expanded={editingStop === stop.placeId}
                                    aria-controls={`trip-stop-fields-${stop.placeId}`}
                                    onClick={() =>
                                      setEditingStop(
                                        editingStop === stop.placeId ? null : stop.placeId,
                                      )
                                    }
                                  >
                                    编辑安排 <span aria-hidden="true">⌄</span>
                                  </button>
                                  <div
                                    className="trip-order-arrows"
                                    role="group"
                                    aria-label={`${stopName}的顺序`}
                                  >
                                    <button
                                      type="button"
                                      aria-label={`上移${stopName}`}
                                      disabled={saving || scenicIndex <= 0}
                                      onClick={() => moveStop(stop.placeId, -1, day.date)}
                                    >
                                      <svg viewBox="0 0 20 20" aria-hidden="true">
                                        <path d="M10 15V5m-4 4 4-4 4 4" />
                                      </svg>
                                    </button>
                                    <button
                                      type="button"
                                      aria-label={`下移${stopName}`}
                                      disabled={saving || scenicIndex >= scenicOrder.length - 1}
                                      onClick={() => moveStop(stop.placeId, 1, day.date)}
                                    >
                                      <svg viewBox="0 0 20 20" aria-hidden="true">
                                        <path d="M10 5v10m-4-4 4 4 4-4" />
                                      </svg>
                                    </button>
                                  </div>
                                </div>
                                <div
                                  className="trip-stop-edit-fields"
                                  id={`trip-stop-fields-${stop.placeId}`}
                                  hidden={editingStop !== stop.placeId}
                                >
                                  <form
                                    className="trip-stop-duration"
                                    key={duration}
                                    onSubmit={(event) => changeDuration(event, stop.placeId)}
                                    onInput={(event) => {
                                      const minutes = event.currentTarget.elements.namedItem(
                                        'minutes',
                                      ) as HTMLInputElement;
                                      minutes.setCustomValidity('');
                                    }}
                                  >
                                    <span>游览时间</span>
                                    <label>
                                      <input
                                        type="number"
                                        name="hours"
                                        min="0"
                                        max="10"
                                        inputMode="numeric"
                                        defaultValue={Math.floor(duration / 60)}
                                        required
                                        disabled={saving}
                                        aria-label={`${stopName}的游览小时`}
                                      />
                                      小时
                                    </label>
                                    <label>
                                      <input
                                        type="number"
                                        name="minutes"
                                        min="0"
                                        max="59"
                                        inputMode="numeric"
                                        defaultValue={duration % 60}
                                        required
                                        disabled={saving}
                                        aria-label={`${stopName}的游览分钟`}
                                      />
                                      分钟
                                    </label>
                                    <button type="submit" disabled={saving}>
                                      应用
                                    </button>
                                  </form>
                                  <label className="trip-stop-day-field">
                                    <span>安排日期</span>
                                    <select
                                      aria-label={`${stopName}的安排日期`}
                                      value={day.date}
                                      disabled={saving || originalOrder.length <= 1}
                                      onChange={(event) =>
                                        moveToDay(stop.placeId, event.target.value)
                                      }
                                    >
                                      {originalOrder.map((entry, dayIndex) => (
                                        <option key={entry.date} value={entry.date}>
                                          第 {dayIndex + 1} 天 · {entry.date}
                                        </option>
                                      ))}
                                    </select>
                                  </label>
                                </div>
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ol>
                    {returnLeg && day.returnStop && (
                      <div className="day-home">
                        <div className="day-endpoint">
                          <strong>
                            {returnLeg.mode === transportMode &&
                            !draft &&
                            context?.returnArrivalTime
                              ? context.returnArrivalTime + ' 返店'
                              : '返回酒店'}
                          </strong>
                          <a
                            href={
                              navigationUrl(
                                day.returnStop.place,
                                returnLeg.mode,
                                returnLeg.from.place,
                              ) ?? undefined
                            }
                            target="_blank"
                            rel="noreferrer"
                            aria-label={`高德导航至${day.returnStop.place.name}`}
                          >
                            {context?.origin?.id === context?.returnHotel?.id && context?.origin
                              ? '返回出发酒店'
                              : day.returnStop.place.name}
                            <span> · 高德导航 ↗</span>
                          </a>
                        </div>
                        <TripLegControls
                          mode={returnLeg.mode}
                          onModeChange={(mode) => changeLegMode(returnLeg, mode)}
                          origin={returnLeg.from.place?.coordinates}
                          destination={day.returnStop.place.coordinates}
                          route={routes.get(returnLeg.key)}
                        >
                          <button
                            type="button"
                            className="trip-leg-info"
                            aria-label={`查看${returnLeg.from.place?.name ?? '最后一站'}到酒店的返程路线`}
                            aria-pressed={selectedLeg === returnLeg.key}
                            onClick={() => focusLeg(returnLeg.key)}
                          >
                            {routeText(routes.get(returnLeg.key), true)}
                          </button>
                        </TripLegControls>
                      </div>
                    )}
                    {!draft && (
                      <details className="day-options">
                        <summary>
                          编辑当天安排
                          {context && (context.totalTravelMinutes ?? 0) > 120 && !issues.length
                            ? ' · 优化路线'
                            : ''}
                        </summary>
                        {context && (
                          <p>
                            游览窗口 {formatScheduleMinutes(context.start)}–
                            {formatScheduleMinutes(context.end)}
                          </p>
                        )}
                        {savedDay?.items.length ? (
                          <form
                            className="trip-day-start"
                            onSubmit={(event) => void saveDayStart(event, day.date)}
                          >
                            <label>
                              首站游览时间
                              <input
                                key={savedDay.items[0]?.startTime}
                                type="time"
                                name="startTime"
                                aria-label={`第 ${day.number} 天首站游览时间`}
                                defaultValue={savedDay.items[0]?.startTime}
                                {...dayStartBounds(trip, day.date)}
                                required
                                disabled={Boolean(draft) || saving || editDisabled}
                              />
                            </label>
                            <button
                              type="submit"
                              disabled={Boolean(draft) || saving || editDisabled}
                            >
                              保存时间
                            </button>
                          </form>
                        ) : null}
                        {stayList.items
                          .filter((stay) => stayForNight(stay, day.date))
                          .map((stay) => (
                            <div className="trip-day-stay" key={stay.id}>
                              {stay.location ? (
                                <button type="button" onClick={() => locateStay(stay.id)}>
                                  当晚 · {stay.name} ↗
                                </button>
                              ) : (
                                <span>当晚 · {stay.name}</span>
                              )}
                              <small>
                                {stay.address || '未填写地址'}
                                {!stay.location && ' · 尚未定位'}
                              </small>
                            </div>
                          ))}
                        {context && (
                          <>
                            {' '}
                            <div className="trip-adjust-actions">
                              {!context.travelComplete && (
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() => setLogisticsReload((n) => n + 1)}
                                >
                                  重新核实交通
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={saving || !!draft || editDisabled || !!logisticsError}
                                onClick={requestReplan}
                              >
                                重新规划全程
                              </button>
                              <button
                                type="button"
                                disabled={saving || editDisabled}
                                onClick={() =>
                                  changeHotel(
                                    context.legs?.some(
                                      (leg) => leg.kind === 'return' && leg.shortfallMinutes > 0,
                                    )
                                      ? context.returnHotel?.id
                                      : (context.origin?.id ?? context.returnHotel?.id),
                                    day.date,
                                  )
                                }
                              >
                                {context.origin || context.returnHotel ? '更换酒店' : '设置酒店'}
                              </button>
                              <button
                                type="button"
                                disabled={saving || !!draft || editDisabled}
                                onClick={() => setAdjustDate(day.date)}
                              >
                                调整景点选择
                              </button>
                            </div>
                          </>
                        )}
                      </details>
                    )}
                  </TripDayTimeline>
                </section>
              );
            })}
          <details
            ref={logisticsSettings}
            className="trip-logistics-bar"
            open={confirmReplan || undefined}
          >
            <summary>
              <span className="trip-logistics-title">全程规划设置</span>
              {logistics.days.some((day) => day.conflicts.length > 0) && (
                <small className="trip-logistics-badge">有时间冲突</small>
              )}
            </summary>
            <div className="trip-logistics-body">
              <TripVerificationStatus
                message={verification.message}
                preparing={verification.preparing}
                ready={verification.ready}
                applying={verification.applying}
                onRetry={() => verification.retry(verification.ready)}
              />

              <label className="trip-schedule-mode">
                <input
                  type="checkbox"
                  checked={freeMode}
                  disabled={saving || Boolean(draft) || editDisabled}
                  onChange={() => void toggleFreeMode()}
                />
                <span>自由安排时间</span>
                <small>
                  {freeMode
                    ? '可修改单个景点游览时长，出发时间可早于 9 点。'
                    : '按当前节奏自动预留游览、交通和休息时间。'}
                </small>
              </label>
              <div className="trip-setup-shortcuts">
                <button type="button" onClick={() => openTool('stay')}>
                  设置酒店
                </button>
                <button type="button" onClick={() => openTool('packing')}>
                  查看行李
                </button>
              </div>
              {logisticsError && (
                <p role="alert">
                  {logisticsError}{' '}
                  <button type="button" onClick={() => setLogisticsReload((v) => v + 1)}>
                    重新读取
                  </button>
                </p>
              )}
              {logistics.days.some((day) => day.conflicts.length > 0) && (
                <p role="status">
                  {logistics.days
                    .filter((d) => d.conflicts.length)
                    .map((d) => d.date.slice(5))
                    .join('、')}{' '}
                  的时间需要调整，可进入当天查看建议。
                </p>
              )}
              {confirmReplan ? (
                <div className="trip-logistics-confirm">
                  <p>
                    高德已核实的方案将替换当前景点顺序和时间，并包含酒店往返。固定活动保留原时间；条件变化或方案过期时，需要重新核实。
                  </p>
                  <div className="trip-logistics-confirm-actions">
                    <button
                      type="button"
                      className="trip-logistics-primary"
                      disabled={
                        saving || !verification.ready || !!draft || editDisabled || !!logisticsError
                      }
                      onClick={() => void replanJourney()}
                    >
                      {saving ? '正在保存…' : verification.ready ? '确认重新规划' : '等待高德核实'}
                    </button>
                    <button type="button" disabled={saving} onClick={() => setConfirmReplan(false)}>
                      取消
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="trip-logistics-primary"
                  disabled={saving || !!draft || editDisabled || !!logisticsError}
                  onClick={() => setConfirmReplan(true)}
                >
                  按酒店与交通重新规划
                </button>
              )}
              <p className="trip-logistics-hint">
                按已保存的{transportNames[trip.planningInput.transportMode]}
                方式比较每天景点顺序，优先减少包含酒店往返的交通时间。分段切换交通方式仅影响路线预览。
              </p>
            </div>
          </details>
        </div>
      </section>
      <section className="trip-detail-map" aria-label="地图与路线" ref={mapPane} tabIndex={-1}>
        <div className="trip-map-dates" data-short={days.length <= 3}>
          <button
            className="trip-date-scroll"
            type="button"
            aria-label="向前滚动日期"
            onClick={() => dateTrack.current?.scrollBy({ left: -220, behavior: 'smooth' })}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m14 6-6 6 6 6" />
            </svg>
          </button>
          <nav
            className="trip-date-track"
            aria-label="选择行程日期"
            ref={dateTrack}
            onWheel={(event) => {
              if (Math.abs(event.deltaY) > Math.abs(event.deltaX))
                event.currentTarget.scrollLeft += event.deltaY;
            }}
          >
            <button type="button" aria-pressed={date === null} onClick={() => showDay(null)}>
              总览
            </button>
            {days.map((day) => (
              <button
                key={day.date}
                type="button"
                aria-pressed={date === day.date}
                aria-label={`第 ${day.number} 天 ${day.date}`}
                onClick={() => showDay(date === day.date ? null : day.date)}
              >
                第 {day.number} 天
              </button>
            ))}
          </nav>
          <button
            className="trip-date-scroll"
            type="button"
            aria-label="向后滚动日期"
            onClick={() => dateTrack.current?.scrollBy({ left: 220, behavior: 'smooth' })}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m10 6 6 6-6 6" />
            </svg>
          </button>
        </div>
        <div className="trip-map-stage">
          {!toolsOpen && !selected && !selectedLeg && sheetState === 'collapsed' && (
            <>
              {!stayGuideDismissed && !logisticsError && missingHotels > 0 && (
                <div className="voyage-hotel">
                  <button type="button" onClick={() => openTool('stay')}>
                    {stayList.items.length ? '补充酒店定位' : '设置出发酒店'} ›
                  </button>
                  <button
                    type="button"
                    aria-label="稍后设置酒店"
                    onClick={() => setStayGuideDismissed(true)}
                  >
                    ×
                  </button>
                </div>
              )}
              {mapPins.length > 0 && (
                <button
                  className="voyage-route-only"
                  type="button"
                  aria-pressed={routeOnly}
                  onClick={() => setRouteOnly(!routeOnly)}
                >
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                  >
                    <circle cx="5" cy="6" r="3" />
                    <circle cx="19" cy="18" r="3" />
                    <path d="M8 6h10a3 3 0 0 1 0 6H6a3 3 0 0 0 0 6h10" />
                  </svg>
                  {routeOnly ? '显示地名' : '仅看路线'}
                </button>
              )}
            </>
          )}
          <TripMap
            pins={mapPins}
            showNames={!routeOnly && !selected && !selectedLeg}
            lines={lines}
            selected={selected}
            selectedLine={selectedLeg}
            onSelect={focusStop}
            onSelectLine={focusLeg}
            onOverview={() => {
              setSelected(null);
              setSelectedLeg(null);
            }}
          />
          {!mapPins.length && <p className="trip-map-empty">所选日期没有可显示的景点坐标。</p>}
          {activeActivity && (
            <section
              className="trip-map-info trip-place-card trip-activity-card"
              aria-label="活动详情"
              ref={activityCard}
              tabIndex={-1}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.stopPropagation();
                  closePlace();
                }
              }}
            >
              <button
                type="button"
                className="trip-map-info-close"
                aria-label="关闭活动详情"
                onClick={closePlace}
              >
                ×
              </button>
              <span className="trip-stop-kind">活动 · 高德地点</span>
              <h3>{activeActivity.title}</h3>
              <p>
                <strong>{activeActivity.placeName}</strong>
                <br />
                {activeActivity.address}
              </p>
              <p>
                {activeActivity.date} · {activeActivity.startTime} ·{' '}
                {activeActivity.durationMinutes} 分钟
              </p>
              {activeActivity.notes && (
                <p className="trip-activity-notes">{activeActivity.notes}</p>
              )}
              <p>活动时间由你安排，往返交通请查看站间路线。</p>
              {activityTravelWarnings.map((message, i) => (
                <p className="trip-add-error" role="status" key={i}>
                  {message}
                </p>
              ))}
              <div className="trip-activity-card-actions">
                <button
                  type="button"
                  disabled={saving || editDisabled || Boolean(draft)}
                  onClick={() =>
                    setAddition({ date: activeActivity.date, activity: activeActivity })
                  }
                >
                  编辑活动
                </button>
                {activePlace && (
                  <a
                    href={
                      navigationUrl(
                        activePlace,
                        arrivalLeg?.mode ?? transportMode,
                        previousPlace,
                      ) ?? undefined
                    }
                    target="_blank"
                    rel="noreferrer"
                  >
                    高德导航 ↗
                  </a>
                )}
              </div>
            </section>
          )}
          {activeStop && activeBookingKey && !activeActivity && (
            <TripPlaceCard
              key={activeBookingKey}
              place={activeStop.place}
              visit={activeStop}
              directions={navigationUrl(
                activeStop.place,
                arrivalLeg?.mode ?? transportMode,
                previousPlace,
              )}
              previous={previousPlace}
              next={nextPlace}
              conflicts={conflicts.get(activeStop.place.id) ?? []}
              moveDates={days.filter((day) => day.date !== activeStop.date)}
              onMove={
                saving || editDisabled
                  ? undefined
                  : (nextDate) => moveToDay(activeStop.place.id, nextDate)
              }
              onReviewChanges={
                changedDays.size ? () => focusRegion(changePreview.current) : undefined
              }
              booking={bookings[activeBookingKey]}
              bookedForAnotherDate={Object.entries(bookings).some(
                ([key, status]) =>
                  key !== activeBookingKey &&
                  key.endsWith(`:${activeStop.place.id}`) &&
                  status === 'booked',
              )}
              onBookingChange={(status) => changeBooking(activeBookingKey, status)}
              onSelect={focusStop}
              onClose={closePlace}
            />
          )}
          {activeStay && (
            <section
              className="trip-map-info trip-route-card trip-stay-map-card"
              aria-label="住宿位置"
            >
              <button
                type="button"
                className="trip-map-info-close"
                aria-label="关闭住宿位置"
                onClick={closePlace}
              >
                ×
              </button>
              <p>住宿位置</p>
              <h3>{activeStay.name}</h3>
              <p>{activeStay.address}</p>
              <a
                href={
                  navigationUrl(
                    {
                      id: activeStay.poiId,
                      name: activeStay.name,
                      address: activeStay.address,
                      coordinates: {
                        longitude: activeStay.longitude,
                        latitude: activeStay.latitude,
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
            </section>
          )}
          {activeLeg && (
            <section className="trip-map-info trip-route-card" aria-label="路段详情">
              <button
                type="button"
                className="trip-map-info-close"
                aria-label="关闭路段详情"
                onClick={() => setSelectedLeg(null)}
              >
                ×
              </button>
              <h3>
                {activeLeg.from.place?.name ?? '上一站'} → {activeLeg.to.place?.name ?? '本站'}
              </h3>
              <p>
                {transportNames[activeLeg.mode]} ·{' '}
                {activeLeg.from.place?.coordinates && activeLeg.to.place?.coordinates
                  ? routeText(routes.get(activeLeg.key))
                  : '景点缺少坐标'}
              </p>
              <p>
                地图当前仅显示这一段，关闭详情后恢复显示全天路线。路线优先考虑耗时，未必是距离最短。
              </p>

              {activeLeg.from.place?.coordinates && activeLeg.to.place?.coordinates && (
                <RouteDisclosure
                  mode={activeLeg.mode}
                  route={activeRoute}
                  origin={activeLeg.from.place.coordinates}
                  destination={activeLeg.to.place.coordinates}
                />
              )}
              {legDirections && (
                <a href={legDirections} target="_blank" rel="noreferrer">
                  在高德查看{activeLeg.mode === 'transit' ? '公交' : ''}路线 ↗
                </a>
              )}
            </section>
          )}
        </div>
        <div className="trip-detail-map-footer">
          {pending > 0 && <p role="status">正在查询 {pending} 段路线…</p>}
          {incomplete.length > 0 && (
            <>
              <p>{incomplete.length} 段暂无轨迹，地图仍可查看景点位置。</p>
              <button
                type="button"
                onClick={() => {
                  for (const { key } of incomplete) resolved.current.delete(key);
                  setRoutes((current) => {
                    const next = new Map(current);
                    for (const { key } of incomplete) next.delete(key);
                    return next;
                  });
                  setAttempt((value) => value + 1);
                }}
              >
                重试路线
              </button>
            </>
          )}
        </div>
      </section>
      <button
        type="button"
        className="trip-map-tools-toggle"
        aria-expanded={toolsOpen}
        aria-controls={toolsOpen ? 'trip-map-tools' : undefined}
        aria-label={toolsOpen ? '收起行程工具' : '展开行程工具'}
        onClick={() => setToolsOpen((value) => !value)}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M5 6h14M5 12h14M5 18h14" />
        </svg>
      </button>
      {toolsOpen && (
        <TripTools
          openRequest={toolRequest}
          trip={trip}
          cityName={cityName}
          guidePlace={activePlace?.name}
          days={originalDays}
          trafficScope={date ?? '全部日期'}
          trafficSummary={previewRoute ? formatRouteSummary(summary) : '路线预览不可用'}
          trafficLegs={
            previewRoute
              ? visibleLegs.map(({ key, from, to, mode }) => {
                  const route = routes.get(key);
                  return {
                    id: key,
                    mode,
                    label: `${from.place?.name ?? '上一站'} → ${to.place?.name ?? '本站'}`,
                    duration:
                      from.place?.coordinates && to.place?.coordinates
                        ? routeText(routes.get(key))
                        : '景点缺少坐标',
                    lines: mode === 'transit' ? transitSummary(routes.get(key)) : '',
                    details: from.place?.coordinates && to.place?.coordinates && (
                      <RouteDisclosure
                        mode={mode}
                        route={route}
                        origin={from.place.coordinates}
                        destination={to.place.coordinates}
                      />
                    ),
                    navigation:
                      from.place && to.place ? navigationUrl(to.place, mode, from.place) : null,
                  };
                })
              : []
          }
          onSelectLeg={focusLeg}
          stays={stayList.items}
          transportPanel={
            <TripTransportPanel
              trip={trip}
              api={api}
              tickets={logistics.tickets}
              loadError={logisticsError}
              onReload={() => setLogisticsReload((v) => v + 1)}
              onChange={(tickets) => {
                setLogistics((value) => ({ ...value, tickets }));
                setLogisticsReload((v) => v + 1);
              }}
            />
          }
          stayPanel={
            <TripStayPanel
              trip={trip}
              api={api}
              value={stayList}
              editRequest={hotelEditRequest}
              onChange={setStayList}
              onPlan={requestReplan}
              onLocate={locateStay}
              loadError={stayLoadError}
              onReload={() => setStayReload((value) => value + 1)}
            />
          }
          packingPanel={<TripPackingPanel trip={trip} api={api} />}
          preparation={
            <TripPreparation
              key={trip.id}
              tripId={trip.id}
              destination={cityName ?? ''}
              startDate={trip.planningInput.startDate ?? ''}
              endDate={trip.planningInput.endDate ?? ''}
              themes={trip.planningInput.themes}
              transport={trip.planningInput.transportMode}
              getState={loadToolState}
              saveState={saveToolState}
              isUniqueLegacyOwner={isUniqueLegacyOwner}
            />
          }
          footprintPanel={
            <div className="trip-tools-form trip-footprint-panel">
              <p className="trip-tool-note">
                按行程日期和地点生成足迹；同一天同一景点已经记录过的不会重复创建。
              </p>
              {footprintProgress(footprintOverview) && (
                <p className="trip-footprint-progress">{footprintProgress(footprintOverview)}</p>
              )}
              <button
                type="button"
                className="workspace-primary"
                disabled={footprintBusy}
                onClick={() => void linkFootprints()}
              >
                {footprintBusy ? '正在关联…' : footprintActionLabel(footprintOverview)}
              </button>
              {footprintError && (
                <p className="trip-add-error" role="alert">
                  {footprintError}
                </p>
              )}
              {footprintLines && (
                <div className="trip-footprint-result" role="status">
                  {footprintLines.map((line) => (
                    <p key={line}>{line}</p>
                  ))}
                  <button
                    type="button"
                    className="trip-tool-link"
                    onClick={() => {
                      window.dispatchEvent(new CustomEvent(OPEN_FOOTPRINTS_EVENT));
                    }}
                  >
                    查看足迹 <span aria-hidden="true">→</span>
                  </button>
                </div>
              )}
            </div>
          }
        />
      )}
    </div>
  );
}

export default function TripDetail({
  cover,
  id,
  api,
  cities,
  routeCache,
  onBack,
  onEditPlanning,
  editDisabled,
  editError,
  onSaved,
}: {
  cover?: import('./trip-photos').Cover;
  id: string;
  api: TripDraftApi;
  cities: Destination[];
  routeCache: RefObject<RouteCache>;
  onBack: () => void;
  onEditPlanning: () => void;
  editDisabled: boolean;
  editError: string;
  onSaved?: TripHostEvents['onSaved'];
}) {
  const [data, setData] = useState<{ trip: Trip; places: Place[] } | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    void api
      .get(id)
      .then(async (trip) => ({ trip, places: await api.getPlaces(trip.planningInput.cityId) }))
      .then((value) => {
        if (active) setData(value);
      })
      .catch((failure) => {
        if (active) setError(tripErrorMessage(failure));
      });
    return () => {
      active = false;
    };
  }, [api, id, attempt]);
  const trip = data?.trip;
  const city = cities.find((item) => item.id === trip?.planningInput.cityId);
  const isUniqueLegacyOwner = useCallback(
    async (destination: string, startDate: string) => {
      const cityNameById = new Map(cities.map((item) => [item.id, item.name]));
      const { items, total } = await api.list(1, 100);
      if (total > 100) return false;
      const matches = items.filter(
        (item) =>
          item.planningInput.startDate === startDate &&
          (cityNameById.get(item.planningInput.cityId) ?? '') === destination,
      );
      return matches.length === 1;
    },
    [api, cities],
  );
  const getTripState = useCallback(
    () => (data?.trip ? api.getState(data.trip.id) : Promise.reject(new Error('行程尚未加载'))),
    [api, data?.trip],
  );
  const saveTripState = useCallback(
    (patch: Parameters<TripDraftApi['saveState']>[1]) =>
      data?.trip ? api.saveState(data.trip.id, patch) : Promise.reject(new Error('行程尚未加载')),
    [api, data?.trip],
  );

  return (
    <main className="trip-workspace trip-detail">
      <TripCover cover={cover} trip={trip} city={city} onBack={onBack} />
      {editError && (
        <p className="workspace-error" role="alert">
          {editError}
        </p>
      )}
      {error && (
        <p className="workspace-error" role="alert">
          {error}{' '}
          <button
            type="button"
            onClick={() => {
              setError('');
              setAttempt((value) => value + 1);
            }}
          >
            重新读取行程
          </button>
        </p>
      )}
      {!data && !error && <p role="status">正在读取行程…</p>}
      {trip && (trip.status === 'draft' || !trip.days.length) && <p>此行程还没有保存每日安排。</p>}
      {data?.trip.status === 'planned' && data.trip.days.length > 0 && (
        <TripSchedule
          trip={data.trip}
          places={data.places}
          previewRoute={api.previewRoute}
          routeCache={routeCache}
          cityName={city?.name}
          cityCode={city?.adcode}
          editDisabled={editDisabled}
          onEditPlanning={onEditPlanning}
          getState={api.getState}
          saveState={api.saveState}
          api={api}
          isUniqueLegacyOwner={isUniqueLegacyOwner}
          onMutated={(updated) => {
            setData({ trip: updated, places: data.places });
            notifyHost(onSaved, updated);
          }}
          onSaveSchedule={async (days) => {
            const { trip: current, places } = data;
            const updated = await api.updateSchedule(current.id, current.revision, days);
            setData({ trip: updated, places });
            notifyHost(onSaved, updated);
          }}
        />
      )}
      {data?.trip.status === 'planned' && !data.trip.days.length && (
        <TripPreparation
          key={data.trip.id}
          tripId={data.trip.id}
          destination={city?.name ?? ''}
          startDate={data.trip.planningInput.startDate ?? ''}
          endDate={data.trip.planningInput.endDate ?? ''}
          themes={data.trip.planningInput.themes}
          transport={data.trip.planningInput.transportMode}
          getState={getTripState}
          saveState={saveTripState}
          isUniqueLegacyOwner={isUniqueLegacyOwner}
        />
      )}
    </main>
  );
}
