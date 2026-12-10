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
import { packingAttention } from './packing-reminder';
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
  const dates = dateRange(trip.days[0]?.date ?? '', trip.days.at(-1)?.date ?? '');
  return (
    trip.days.length === dates.length &&
    trip.days.every((day, i) => day.date === dates[i] && validIds(day.placeIds)) &&
    validIds(trip.days.flatMap((day) => day.placeIds))
  );
}

function TripEditor({
  api,
  resource,
  readOnly = false,
  initialStep = 0,
  ownerId,
  locationAttempted,
  preferences,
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
  onBack: () => void;
  places: Place[];
  city: Destination;
  cities: Destination[];
  provinces: Destination[];
  onCityChange: (city: Destination, resource?: Trip | null) => void;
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
    // 仅恢复同一用户、同一资源和同一版本的未提交输入，不覆盖较新的服务端版本。
    try {
      const cached = JSON.parse(
        sessionStorage.getItem(`travel:editing:${ownerId}:${resource?.id ?? 'new'}`) ?? 'null',
      );
      if (!resource && cached?.state?.draft && cached.state.draft.cityId !== city.id) {
        const previous = cached.state.draft;
        const carried = {
          ...serverState,
          draft: {
            ...serverState.draft,
            startDate: previous.startDate,
            endDate: previous.endDate,
            pace: previous.pace,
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
      initialState={initial}
      initialTitle={resource?.title}
      pageTitle={readOnly ? '查看行程' : resource ? '编辑行程' : '新建行程'}
      readOnly={readOnly}
      cities={cities}
      provinces={provinces}
      onCityChange={
        readOnly || resource?.status === 'planned'
          ? undefined
          : (next) => onCityChange(next, flow.getCurrentTrip())
      }
      reverseGeocode={resource ? undefined : api.reverseGeocode}
      initialView={resource?.status === 'planned' && initialStep === 0 ? 'trip' : 'wizard'}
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
      onGenerateProposal={async (draft) => {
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
  const [deletion, setDeletion] = useState<Trip | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [editor, setEditor] = useState<{
    resource: Trip | null;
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
    Promise.all([api.list(page), api.getPlaces(city.id)])
      .then(([data, catalog]) => {
        if (active) {
          setList(data);
          setPlaces(catalog);
          if (page > 1 && !data.items.length)
            setPage(Math.max(1, Math.ceil(data.total / data.pageSize)));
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
  }, [api, page, refresh, editor, opening, city]);
  const [otherPlaces, setOtherPlaces] = useState<Place[]>([]);
  useEffect(() => {
    if (editor || opening) return;
    let active = true;
    let busy = false;
    const update = async () => {
      if (document.hidden || busy) return;
      busy = true;
      try {
        const next = await api.list(page);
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
  }, [api, page, editor, opening]);
  useEffect(() => {
    let active = true;
    const cityIds = new Set(
      list?.items
        .filter(
          (trip) =>
            trip.planningInput.selectedPlaceIds.length || trip.days.some((day) => day.items.length),
        )
        .map((trip) => trip.planningInput.cityId),
    );
    if (city) cityIds.delete(city.id);
    Promise.all(Array.from(cityIds, (id) => api.getPlaces(id).catch(() => []))).then((groups) => {
      if (active) setOtherPlaces(groups.flat());
    });
    return () => {
      active = false;
    };
  }, [api, list, city]);
  const placeNames = useMemo(
    () => new Map([...otherPlaces, ...(places ?? [])].map((place) => [place.id, place.name])),
    [places, otherPlaces],
  );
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
    setError('');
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
      setError(tripErrorMessage(error));
    } finally {
      setDeleting(false);
    }
  }
  const onCityChange = useCallback(
    (next: Destination, resource?: Trip | null) => {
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
            setEditor({ resource: updated });
          }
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
          key={detailId}
          id={detailId}
          api={api}
          cities={cities}
          routeCache={routeCache}
          onBack={back}
          onEdit={() => void open(detailId)}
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
          onBack={back}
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
          <h1>我的行程</h1>
          <button
            className="workspace-primary"
            disabled={opening || loading || !places || !city || !!deletion}
            onClick={() => {
              requestedEntry.current = 'new';
              setEditor({ resource: null });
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
            <div className="journey-list">
              {list?.items.some((trip) => packingAttention(trip) > 0) && (
                <p className="journey-packing-explainer">
                  <strong>出发前，别忘了整理行李</strong>
                  标有“未装好”的行程还有待打包物品，进入行程后点“查看行李”。全部勾选后红点消失。
                </p>
              )}
              {list?.items.map((trip) => (
                <TripListRow
                  key={trip.id}
                  trip={trip}
                  city={cities.find((item) => item.id === trip.planningInput.cityId)?.name}
                  names={placeNames}
                  disabled={opening || !!deletion}
                  confirming={deletion?.id === trip.id}
                  deleting={deleting}
                  onView={() => openDetails(trip.id)}
                  onEdit={() => void open(trip.id)}
                  onDelete={() => setDeletion(trip)}
                  onCancel={() => setDeletion(null)}
                  onConfirm={() => void remove()}
                />
              ))}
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
