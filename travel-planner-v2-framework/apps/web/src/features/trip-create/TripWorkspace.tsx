import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  BPlaces,
  PublicUser,
  TravelPreferences,
  Trip,
  TripList,
  Place,
  Destination,
} from '@travel/shared';
import { assignCovers, selectionKey, type RemotePhoto } from './trip-photos';
import { tripPreferenceDefaults } from '../profile/travel-preferences';
import { dateRange } from '../../data/planner';
import { normalizeThemes } from '../../data/planner-storage';
import type { PlannerState } from '../../data/planner-storage';
import NewTripPage, { type TripDraftStorage } from './NewTripPage';
import TripDetail from './TripDetail';
import { createRecommendationFlow } from './recommendation-flow';
import { createTripDraftApi, fromServerTrip, type TripDraftApi } from './trip-draft-client';
import { tripErrorMessage } from './trip-errors';
import './trip-workspace.css';
import TripListRow from './TripListRow';
import { notifyHost, tripEntryKey, type TripEntry, type TripHostEvents } from './host-integration';

// 正式软件只需注入当前用户和取 token 的函数；登录页、导航仍由宿主负责。
export interface TripWorkspaceProps extends TripHostEvents {
  user: PublicUser;
  getAccessToken: () => string | null | Promise<string | null>;
  onSignOut?: () => void;
  /** 由宿主提供的「我的资料」入口；不传则不显示该按钮。 */
  onOpenProfile?: () => void;
  api?: TripDraftApi;
  embedded?: boolean;
  entry?: TripEntry;
}
function emptyState(cityId: string, preferences?: TravelPreferences): PlannerState {
  return {
    draft: {
      cityId,
      startDate: '',
      endDate: '',
      ...tripPreferenceDefaults(preferences),
      selectedPlaceIds: [],
    },
    trip: null,
  };
}
function validCachedState(value: PlannerState, places: Place[], cityId: string): boolean {
  const ids = new Set(places.map((place) => place.id));
  const validIds = (value: unknown): value is string[] =>
    Array.isArray(value) &&
    new Set(value).size === value.length &&
    value.every((id) => ids.has(id));
  const draft = value?.draft;
  if (
    !draft ||
    draft.cityId !== cityId ||
    typeof draft.startDate !== 'string' ||
    typeof draft.endDate !== 'string' ||
    !validIds(draft.selectedPlaceIds) ||
    (draft.dailyBudget != null && !Number.isInteger(draft.dailyBudget)) ||
    !['relaxed', 'standard', 'intensive'].includes(draft.pace) ||
    !['walking', 'transit', 'driving'].includes(draft.transport) ||
    !Array.isArray(draft.themes) ||
    normalizeThemes(draft.themes).length !== draft.themes.length
  )
    return false;
  const trip = value.trip;
  if (trip === null) return true;
  if (
    !trip ||
    typeof trip.title !== 'string' ||
    !Array.isArray(trip.days) ||
    !trip.days.length ||
    !['relaxed', 'standard', 'intensive'].includes(trip.pace) ||
    !['walking', 'transit', 'driving'].includes(trip.transport) ||
    !Array.isArray(trip.themes) ||
    normalizeThemes(trip.themes).length !== trip.themes.length
  )
    return false;
  if (trip.durations !== undefined) {
    if (
      !trip.durations ||
      typeof trip.durations !== 'object' ||
      Array.isArray(trip.durations) ||
      Object.entries(trip.durations).some(
        ([placeId, minutes]) =>
          !ids.has(placeId) ||
          typeof minutes !== 'number' ||
          !Number.isInteger(minutes) ||
          minutes < 15 ||
          minutes > 720,
      )
    )
      return false;
  }
  const dates = dateRange(trip.days[0]?.date ?? '', trip.days.at(-1)?.date ?? '');
  return (
    trip.days.length === dates.length &&
    trip.days.every((day, i) => day.date === dates[i] && validIds(day.placeIds)) &&
    validIds(trip.days.flatMap((day) => day.placeIds))
  );
}

type JourneyPreferences = { order: string[]; completed: string[] };

const journeyPageSize = 20;

async function listJourneys(api: TripDraftApi): Promise<TripList> {
  const first = await api.list(1, 100);
  const items = [...first.items];
  for (let page = 2; items.length < first.total; page += 1) {
    const next = await api.list(page, first.pageSize);
    if (!next.items.length) break;
    items.push(...next.items);
  }
  const uniqueItems = [...new Map(items.map((trip) => [trip.id, trip])).values()];
  return { items: uniqueItems, total: uniqueItems.length, page: 1, pageSize: journeyPageSize };
}

function readJourneyPreferences(key: string): JourneyPreferences {
  try {
    const saved = JSON.parse(
      localStorage.getItem(key) ?? 'null',
    ) as Partial<JourneyPreferences> | null;
    return {
      order: (Array.isArray(saved?.order) ? saved.order : []).filter(
        (id) => typeof id === 'string',
      ),
      completed: (Array.isArray(saved?.completed) ? saved.completed : []).filter(
        (id) => typeof id === 'string',
      ),
    };
  } catch {
    return { order: [], completed: [] };
  }
}

function TripEditor({
  api,
  resource,
  readOnly = false,
  initialStep = 0,
  ownerId,
  locationAttempted,
  preferences,
  fresh,
  cityDraft,
  onBack,
  places,
  city,
  cities,
  provinces,
  onCityChange,
  events,
}: {
  api: TripDraftApi;
  resource: Trip | null;
  readOnly?: boolean;
  initialStep?: number;
  locationAttempted: { current: boolean };
  ownerId: string;
  preferences?: TravelPreferences;
  fresh?: boolean;
  cityDraft?: PlannerState['draft'];
  onBack: () => void;
  places: Place[];
  city: Destination;
  cities: Destination[];
  provinces: Destination[];
  onCityChange: (city: Destination, resource: Trip | null, draft: PlannerState['draft']) => void;
  events: TripHostEvents;
}) {
  const [allowReset, setAllowReset] = useState(initialStep === 3);
  const allowed = useRef(initialStep === 3);
  const [added, setAdded] = useState<Place[]>([]);
  const catalog = useMemo(
    () => [...new Map([...places, ...added].map((p) => [p.id, p])).values()],
    [places, added],
  );
  const currentCatalog = useRef(catalog);
  currentCatalog.current = catalog;
  const [flow] = useState(() =>
    createRecommendationFlow(api, resource, {
      acknowledgeScheduleReset: () => allowed.current,
      get places() {
        return currentCatalog.current;
      },
    }),
  );
  const [initial] = useState(() => {
    const serverState = resource ? fromServerTrip(resource) : emptyState(city.id, preferences);
    // 切换城市时只清空旧城市的景点，本次偏好不依赖浏览器存储。
    if (cityDraft)
      return { draft: { ...cityDraft, cityId: city.id, selectedPlaceIds: [] }, trip: null };
    // 仅恢复同一用户、同一资源和同一版本的未提交输入，不覆盖较新的服务端版本。
    try {
      const cached = JSON.parse(
        sessionStorage.getItem(`travel:editing:${ownerId}:${resource?.id ?? 'new'}`) ?? 'null',
      );
      // 从列表点新建时重新取账号偏好。刷新或切换城市仍保留本次修改。
      if (!resource && fresh && cached?.state?.draft) {
        cached.state.draft = { ...cached.state.draft, ...tripPreferenceDefaults(preferences) };
        cached.state.trip = null;
      }
      if (!resource && cached?.state?.draft && cached.state.draft.cityId !== city.id) {
        const previous = cached.state.draft;
        const carried = {
          ...serverState,
          draft: {
            ...serverState.draft,
            startDate: previous.startDate,
            endDate: previous.endDate,
            pace: previous.pace,
            transport: previous.transport,
            dailyBudget: previous.dailyBudget ?? null,
            themes: previous.themes,
          },
        };
        if (validCachedState(carried, places, city.id)) return carried;
      }
      if (
        cached &&
        cached.revision === (resource?.revision ?? null) &&
        validCachedState(cached.state, places, city.id)
      )
        return cached.state as PlannerState;
    } catch {
      /* 缓存不可用时读取服务端。 */
    }
    return serverState;
  });
  const lastState = useRef(initial);
  const [storage] = useState<TripDraftStorage>(() => ({
    load: () => initial,
    save: (state) => {
      lastState.current = state;
      try {
        const current = flow.getCurrentTrip();
        const cached = JSON.stringify({ revision: current?.revision ?? null, state });
        sessionStorage.setItem(`travel:editing:${ownerId}:${current?.id ?? 'new'}`, cached);
        // 创建成功后不让“新建”缓存再次创建同一份行程。
        if (current) sessionStorage.removeItem(`travel:editing:${ownerId}:new`);
        return true;
      } catch {
        return false;
      }
    },
  }));
  return (
    <NewTripPage
      locationAttempted={locationAttempted}
      catalogPlaces={catalog}
      onOnlineSearch={
        api.searchOnline &&
        (async (keyword) => {
          const results = await api.searchOnline!(city.id, keyword);
          setAdded((current) => [
            ...new Map([...current, ...results].map((place) => [place.id, place])).values(),
          ]);
          return results;
        })
      }
      city={{ id: city.id, name: city.name }}
      preferenceDefaults={tripPreferenceDefaults(preferences)}
      initialState={initial}
      initialTitle={resource?.title}
      pageTitle={
        readOnly
          ? '查看行程'
          : resource?.status === 'planned'
            ? '修改规划条件'
            : resource
              ? '继续填写'
              : '新建行程'
      }
      readOnly={readOnly}
      cities={cities}
      provinces={provinces}
      onCityChange={
        readOnly || resource?.status === 'planned'
          ? undefined
          : (next) => onCityChange(next, flow.getCurrentTrip() ?? null, lastState.current.draft)
      }
      reverseGeocode={resource ? undefined : api.reverseGeocode}
      initialView={readOnly && resource?.status === 'planned' ? 'trip' : 'wizard'}
      onAcceptRecommendation={
        resource?.status === 'planned' && !readOnly
          ? async (input) => {
              try {
                await flow.onAcceptRecommendation(input);
              } catch (error) {
                storage.save(lastState.current);
                throw error;
              }
              notifyHost(events.onSaved, flow.getCurrentTrip()!);
              try {
                sessionStorage.removeItem(`travel:editing:${ownerId}:${resource.id}`);
              } catch {
                // Saved on the server even when browser storage is unavailable.
              }
            }
          : undefined
      }
      initialStep={initialStep}
      initialSchedule={
        resource &&
        initial.trip &&
        initial.trip.pace === resource.planningInput.pace &&
        initial.trip.transport === resource.planningInput.transportMode &&
        JSON.stringify(initial.trip.days) ===
          JSON.stringify(
            resource.days.map((day) => ({
              date: day.date,
              placeIds: day.items.map((item) => item.placeId),
            })),
          )
          ? resource.days
          : undefined
      }
      storage={storage}
      onBack={onBack}
      resetControl={
        resource?.status === 'planned'
          ? {
              allowed: allowReset,
              onChange: (value) => {
                allowed.current = value;
                setAllowReset(value);
              },
            }
          : undefined
      }
      onSaveDraft={async (input) => {
        try {
          await flow.onSaveDraft(input);
          notifyHost(events.onDraftSaved, flow.getCurrentTrip()!);
        } finally {
          storage.save(lastState.current);
        }
      }}
      onPrepareProposal={readOnly ? undefined : flow.onPrepareProposal}
      onGenerateProposal={async (draft) => {
        if (resource?.status === 'planned' && !readOnly) return flow.onPreviewRecommendation(draft);
        try {
          const proposal = await flow.onGenerateProposal(draft);
          notifyHost(events.onDraftSaved, flow.getCurrentTrip()!);
          return proposal;
        } finally {
          storage.save(lastState.current);
        }
      }}
      onComplete={async (result) => {
        try {
          await flow.onComplete(result);
        } catch (error) {
          storage.save(lastState.current);
          throw error;
        }
        const id = flow.getCurrentTrip()!.id;
        notifyHost(events.onSaved, flow.getCurrentTrip()!);
        try {
          sessionStorage.removeItem(`travel:editing:${ownerId}:${id}`);
          sessionStorage.removeItem(`travel:editing:${ownerId}:new`);
        } catch {
          /* 服务端已保存成功，不把缓存清理失败报告为保存失败。 */
        }
      }}
    />
  );
}

export default function TripWorkspace({
  user,
  getAccessToken,
  onSignOut,
  onOpenProfile,
  api: suppliedApi,
  embedded = false,
  entry,
  onNavigate,
  onSaved,
  onDraftSaved,
  onDeleted,
}: TripWorkspaceProps) {
  const api = useMemo(
    () => suppliedApi ?? createTripDraftApi({ getAccessToken }),
    [suppliedApi, getAccessToken],
  );
  const [list, setList] = useState<TripList | null>(null);
  const locationAttempted = useRef(false);
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [city, setCity] = useState<Destination | null>(null);
  const [cities, setCities] = useState<Destination[]>([]);
  const [provinces, setProvinces] = useState<Destination[]>([]);
  const [cityError, setCityError] = useState('');
  const journeyPreferencesKey = `travel:journey-preferences:${user.id}`;
  const [journeyPreferences, setJourneyPreferences] = useState(() =>
    readJourneyPreferences(journeyPreferencesKey),
  );
  const [journeyPreferencesError, setJourneyPreferencesError] = useState('');
  const [selectedPage, setPage] = useState(1);
  const { activeTrips, orderedTrips } = useMemo(() => {
    const orderById = new Map(journeyPreferences.order.map((id, index) => [id, index]));
    const tripsById = new Map(list?.items.map((trip) => [trip.id, trip]));
    const completed = new Set(journeyPreferences.completed);
    const activeTrips = (list?.items ?? [])
      .filter((trip) => !completed.has(trip.id))
      .sort((a, b) => (orderById.get(a.id) ?? Infinity) - (orderById.get(b.id) ?? Infinity));
    const completedTrips = Array.from(completed, (id) => tripsById.get(id)).filter(
      (trip): trip is Trip => trip !== undefined,
    );
    return { activeTrips, orderedTrips: [...activeTrips, ...completedTrips] };
  }, [list, journeyPreferences]);
  const activeIds = activeTrips.map((trip) => trip.id);
  const page = Math.min(
    selectedPage,
    Math.max(1, Math.ceil(orderedTrips.length / journeyPageSize)),
  );
  const pageTrips = orderedTrips.slice((page - 1) * journeyPageSize, page * journeyPageSize);

  function saveJourneyPreferences(next: JourneyPreferences) {
    setJourneyPreferences(next);
    try {
      localStorage.setItem(journeyPreferencesKey, JSON.stringify(next));
      setJourneyPreferencesError('');
    } catch {
      setJourneyPreferencesError('当前浏览器无法保存行程顺序和完成状态。');
    }
  }

  function moveJourney(id: string, index: number) {
    const source = activeIds.indexOf(id);
    if (source < 0 || index < 0 || index >= activeIds.length || source === index) return;
    const order = [...activeIds];
    order.splice(source, 1);
    order.splice(index, 0, id);
    saveJourneyPreferences({
      ...journeyPreferences,
      order: [...order, ...journeyPreferences.order.filter((id) => !activeIds.includes(id))],
    });
    setPage(Math.floor(index / journeyPageSize) + 1);
  }

  const [deletion, setDeletion] = useState<Trip | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [editor, setEditor] = useState<{
    resource: Trip | null;
    fresh?: boolean;
    cityDraft?: PlannerState['draft'];
    readOnly?: boolean;
    initialStep?: number;
  } | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const routeCache = useRef({ tripId: '', results: new Map<string, BPlaces.RoutePreview>() });
  const [loading, setLoading] = useState(false);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState('');
  const [listError, setListError] = useState('');
  const [entryRetry, setEntryRetry] = useState(0);
  const requestId = useRef(0);
  const requestedEntry = useRef('list');
  const externalEntryKey = entry ? tripEntryKey(entry) : null;
  useEffect(() => {
    let active = true;
    Promise.all([api.listCities(), api.listProvinces()])
      .then(([cityList, provinceList]) => {
        if (!active) return;
        setCities(cityList);
        setProvinces(provinceList);
        if (cityList[0]) setCity(cityList.find((item) => item.adcode === '110100') ?? cityList[0]);
        else setCityError('当前没有可用的城市目录，请先运行 npm run db:seed:b');
      })
      .catch((error) => {
        if (active) setCityError(tripErrorMessage(error));
      });
    return () => {
      active = false;
    };
  }, [api]);
  useEffect(() => {
    if (!externalEntryKey || externalEntryKey === requestedEntry.current) return;
    if (!city) return;
    requestedEntry.current = externalEntryKey;
    const request = ++requestId.current;
    let active = true;
    let finished = false;
    setError('');
    setDeletion(null);
    if (externalEntryKey === 'list') {
      setEditor(null);
      setDetailId(null);
      setRefresh((v) => v + 1);
      setOpening(false);
      return;
    }
    if (externalEntryKey.startsWith('detail:')) {
      setEditor(null);
      setDetailId(externalEntryKey.slice('detail:'.length));
      setOpening(false);
      return;
    }
    setOpening(true);
    setEditor(null);
    setDetailId(null);
    const tripId = externalEntryKey.startsWith('edit:') ? externalEntryKey.slice(5) : null;
    (tripId ? api.get(tripId) : Promise.resolve(null))
      .then(
        async (resource) =>
          [await api.getPlaces(resource?.planningInput.cityId ?? city.id), resource] as const,
      )
      .then(([catalog, resource]) => {
        if (!active || request !== requestId.current) return;
        if (resource) {
          const destination = cities.find((item) => item.id === resource.planningInput.cityId);
          if (destination) setCity(destination);
          fromServerTrip(resource);
          if (
            resource.planningInput.selectedPlaceIds.some((id) => !catalog.some((p) => p.id === id))
          )
            throw new Error('行程景点与当前目录不一致，请核对资料');
        }
        setPlaces(catalog);
        setEditor({ resource });
      })
      .catch((error) => {
        if (active && request === requestId.current) setError(tripErrorMessage(error));
      })
      .finally(() => {
        finished = true;
        if (active && request === requestId.current) setOpening(false);
      });
    return () => {
      active = false;
      // StrictMode会清理并重新执行挂载效果；未完成的请求必须允许下一次效果重试。
      if (!finished && requestedEntry.current === externalEntryKey) requestedEntry.current = '';
    };
  }, [externalEntryKey, api, entryRetry, city]);
  useEffect(() => {
    if (editor || opening || !city) return;
    let active = true;
    setLoading(true);
    setListError('');
    Promise.all([listJourneys(api), api.getPlaces(city.id)])
      .then(([data, catalog]) => {
        if (active) {
          setList(data);
          setPlaces(catalog);
        }
      })
      .catch((error) => {
        if (active) setListError(tripErrorMessage(error));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [api, refresh, editor, opening, city]);
  const [otherPlaces, setOtherPlaces] = useState<Place[]>([]);
  useEffect(() => {
    if (editor || opening) return;
    let active = true;
    let busy = false;
    const update = async () => {
      if (document.hidden || busy) return;
      busy = true;
      try {
        const next = await listJourneys(api);
        if (active) setList(next);
      } catch {
        /* 保留已显示的状态，稍后重试。 */
      } finally {
        busy = false;
      }
    };
    const timer = setInterval(() => void update(), 30000);
    window.addEventListener('travel-reminders-changed', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('travel-reminders-changed', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, [api, editor, opening]);
  const otherCityIds = Array.from(
    new Set(
      pageTrips
        .filter(
          (trip) =>
            trip.planningInput.cityId !== city?.id &&
            (trip.planningInput.selectedPlaceIds.length ||
              trip.days.some((day) => day.items.length)),
        )
        .map((trip) => trip.planningInput.cityId),
    ),
  )
    .sort()
    .join(',');
  useEffect(() => {
    let active = true;
    const cityIds = otherCityIds ? otherCityIds.split(',') : [];
    Promise.all(cityIds.map((id) => api.getPlaces(id).catch(() => []))).then((groups) => {
      if (active) setOtherPlaces(groups.flat());
    });
    return () => {
      active = false;
    };
  }, [api, otherCityIds]);
  const coverPlaces = useMemo(
    () => new Map([...otherPlaces, ...(places ?? [])].map((place) => [place.id, place])),
    [places, otherPlaces],
  );
  const [remote, setRemote] = useState(new Map<string, RemotePhoto[]>());
  const [failed, setFailed] = useState(new Set<string>());
  const { covers, galleries, missing } = useMemo(
    () => assignCovers(list?.items ?? [], cities, coverPlaces, remote, failed),
    [list, cities, coverPlaces, remote, failed],
  );
  const pendingPhotos = useRef(new Set<string>());
  useEffect(() => {
    if (!api.coverOptions || detailId || editor) return;
    for (const { trip: item, placeIds } of missing) {
      if (pendingPhotos.current.size >= 2) break;
      const key = selectionKey(item);
      if (pendingPhotos.current.has(key)) continue;
      pendingPhotos.current.add(key);
      void api
        .coverOptions(item.id, AbortSignal.timeout(9000), placeIds)
        .catch(() => [])
        .then((options) => {
          pendingPhotos.current.delete(key);
          setRemote((previous) => new Map(previous).set(key, options));
        });
    }
  }, [api, missing, detailId, editor]);
  const back = useCallback(() => {
    locationAttempted.current = false;
    requestId.current++;
    setEditor(null);
    setDetailId(null);
    setError('');
    setOpening(false);
    setRefresh((value) => value + 1);
    requestedEntry.current = 'list';
    notifyHost(onNavigate, { view: 'list' });
  }, [onNavigate]);
  function openDetails(id: string) {
    requestId.current++;
    setEditor(null);
    setDetailId(id);
    setError('');
    requestedEntry.current = `detail:${id}`;
    notifyHost(onNavigate, { view: 'detail', tripId: id });
  }
  async function open(id: string, readOnly = false, initialStep = 0) {
    const request = ++requestId.current;
    setOpening(true);
    setError('');
    try {
      const resource = await api.get(id);
      fromServerTrip(resource); // 不支持的城市应在列表提示，不让编辑器崩溃。
      const catalog = await api.getPlaces(resource.planningInput.cityId);
      if (resource.planningInput.selectedPlaceIds.some((id) => !catalog.some((p) => p.id === id)))
        throw new Error('行程包含当前目录中不存在的景点，请先与景点数据负责人核对。');
      if (request === requestId.current) {
        setDetailId(null);
        setPlaces(catalog);
        setCity(cities.find((item) => item.id === resource.planningInput.cityId) ?? city);
        setEditor({ resource, readOnly, initialStep });
        requestedEntry.current = `edit:${id}`;
        notifyHost(onNavigate, { view: 'edit', tripId: id });
      }
    } catch (error) {
      if (request === requestId.current) setError(tripErrorMessage(error));
    } finally {
      if (request === requestId.current) setOpening(false);
    }
  }
  async function remove() {
    if (!deletion || deleting) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await api.remove(deletion.id, deletion.revision);
      notifyHost(onDeleted, deletion);
      try {
        sessionStorage.removeItem(`travel:editing:${user.id}:${deletion.id}`);
      } catch {
        /* 删除成功不依赖缓存。 */
      }
      setDeletion(null);
      setRefresh((v) => v + 1);
    } catch (error) {
      setDeleteError(tripErrorMessage(error));
    } finally {
      setDeleting(false);
    }
  }
  const onCityChange = useCallback(
    (next: Destination, resource: Trip | null, cityDraft: PlannerState['draft']) => {
      const request = ++requestId.current;
      setOpening(true);
      setError('');
      api
        .getPlaces(next.id)
        .then(async (catalog) => {
          if (request !== requestId.current) return;
          if (resource) {
            const updated = await api.update(resource.id, {
              expectedRevision: resource.revision,
              planningInput: { cityId: next.id },
            });
            if (request !== requestId.current) return;
            setEditor({ resource: updated, cityDraft });
          } else setEditor({ resource: null, cityDraft });
          setCity(next);
          setPlaces(catalog);
          setOpening(false);
        })
        .catch((failure) => {
          if (request !== requestId.current) return;
          setError(tripErrorMessage(failure));
          setOpening(false);
        });
    },
    [api, externalEntryKey],
  );

  if (opening)
    return (
      <section className={`suixin-trips${embedded ? ' is-embedded' : ''}`}>
        <main className="trip-workspace">
          <p role="status">正在打开行程…</p>
          <button
            onClick={() => {
              setOpening(false);
              back();
            }}
          >
            返回行程列表
          </button>
        </main>
      </section>
    );
  if (detailId)
    return (
      <section className={`suixin-trips${embedded ? ' is-embedded' : ''}`}>
        <TripDetail
          cover={covers.get(detailId)}
          key={detailId}
          id={detailId}
          api={api}
          cities={cities}
          routeCache={routeCache}
          onBack={back}
          onEditPlanning={() => void open(detailId)}
          editDisabled={!city}
          editError={error}
          onSaved={onSaved}
        />
      </section>
    );
  if (editor && places && city)
    return (
      <section className={`suixin-trips${embedded ? ' is-embedded' : ''}`}>
        {error && <p role="alert">{error}</p>}
        <TripEditor
          key={`${editor.resource?.id ?? 'new'}:${city.id}`}
          api={api}
          resource={editor.resource}
          readOnly={editor.readOnly}
          initialStep={editor.initialStep}
          locationAttempted={locationAttempted}
          ownerId={user.id}
          preferences={user.travelPreferences}
          fresh={editor.fresh}
          cityDraft={editor.cityDraft}
          onBack={
            editor.resource?.status === 'planned' ? () => openDetails(editor.resource!.id) : back
          }
          places={places}
          city={city}
          cities={cities}
          provinces={provinces}
          onCityChange={onCityChange}
          events={{ onSaved, onDraftSaved }}
        />
      </section>
    );
  return (
    <section className={`suixin-trips${embedded ? ' is-embedded' : ''}`}>
      <main className="trip-workspace journeys">
        <header>
          <div>
            <h1>我的行程</h1>
            <p className="voyage-count">
              {list?.total ? '共 ' + list.total + ' 份旅行计划' : '下一站，想去哪儿？'}
            </p>
          </div>
          <button
            className="workspace-primary"
            disabled={opening || loading || !places || !city || !!deletion}
            onClick={() => {
              requestedEntry.current = 'new';
              setEditor({ resource: null, fresh: true });
              notifyHost(onNavigate, { view: 'new' });
            }}
          >
            ＋ 新建行程
          </button>
        </header>
        {!embedded && (onOpenProfile || onSignOut) && (
          <div className="workspace-actions">
            <span>{user.displayName ?? user.email}</span>
            {onOpenProfile && <button onClick={onOpenProfile}>我的资料</button>}
            {onSignOut && <button onClick={onSignOut}>退出登录</button>}
          </div>
        )}
        {(error || listError || cityError) && (
          <p role="alert" className="workspace-error">
            {[error, listError, cityError].filter(Boolean).join(' ')}
            <button
              disabled={deleting}
              onClick={() => {
                if (error && externalEntryKey && externalEntryKey !== 'list') {
                  requestedEntry.current = '';
                  setEntryRetry((value) => value + 1);
                } else setRefresh((value) => value + 1);
              }}
            >
              {error && externalEntryKey && externalEntryKey !== 'list'
                ? '重试打开行程'
                : '重新读取列表'}
            </button>
          </p>
        )}
        {loading ? (
          <p role="status">正在读取行程…</p>
        ) : (
          <>
            {list?.items.length === 0 && (
              <section className="workspace-empty">还没有行程，创建你的第一份旅行计划。</section>
            )}
            {journeyPreferencesError && (
              <p role="alert" className="workspace-error">
                {journeyPreferencesError}
              </p>
            )}
            <div className="journey-list" data-trip-sort-list>
              {pageTrips.map((trip, pageIndex) => {
                const index = activeIds.indexOf(trip.id);
                return (
                  <TripListRow
                    key={trip.id}
                    trip={trip}
                    photos={galleries.get(trip.id) ?? []}
                    onPhotoError={(src) => setFailed((old) => new Set(old).add(src))}
                    number={(page - 1) * journeyPageSize + pageIndex + 1}
                    city={cities.find((item) => item.id === trip.planningInput.cityId)?.name}
                    disabled={opening || !!deletion}
                    confirming={deletion?.id === trip.id}
                    deleting={deleting}
                    deleteError={deleteError}
                    completed={journeyPreferences.completed.includes(trip.id)}
                    canMoveUp={index > 0}
                    canMoveDown={index >= 0 && index < activeIds.length - 1}
                    onMove={(position) =>
                      moveJourney(trip.id, position === 'top' ? 0 : activeIds.length - 1)
                    }
                    onReorder={(target) => moveJourney(trip.id, activeIds.indexOf(target))}
                    onComplete={(completed) =>
                      saveJourneyPreferences({
                        ...journeyPreferences,
                        completed: completed
                          ? [...new Set([...journeyPreferences.completed, trip.id])]
                          : journeyPreferences.completed.filter((id) => id !== trip.id),
                      })
                    }
                    onView={() => openDetails(trip.id)}
                    onEdit={() => void open(trip.id)}
                    onDelete={() => {
                      setDeleteError('');
                      setDeletion(trip);
                    }}
                    onCancel={() => setDeletion(null)}
                    onConfirm={() => void remove()}
                  />
                );
              })}
            </div>
            {list && list.total > list.pageSize && (
              <nav className="workspace-pagination" aria-label="行程分页">
                <button
                  disabled={page === 1 || opening || !!deletion}
                  onClick={() => setPage(page - 1)}
                >
                  上一页
                </button>
                <span>
                  第 {page} 页 / 共 {Math.ceil(list.total / list.pageSize)} 页
                </span>
                <button
                  disabled={page * list.pageSize >= list.total || opening || !!deletion}
                  onClick={() => setPage(page + 1)}
                >
                  下一页
                </button>
              </nav>
            )}
          </>
        )}
      </main>
    </section>
  );
}
