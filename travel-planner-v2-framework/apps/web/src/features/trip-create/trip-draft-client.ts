import type {
  BPlaces,
  Proposal,
  PlanningInput,
  ScheduleDay,
  Place,
  Destination,
  PageResult,
  TripStateDocument,
  TripActivityInput,
  FootprintPlaceSearchResult,
  TripStayInput,
  TripStayList,
  PackingSuggestions,
  PackingList,
  AddPackingItems,
  TripFootprintsOverview,
  TripFootprintsSyncResult,
  TransportTicket,
  TransportTicketInput,
  TripLogistics,
  TripReplanJob,
} from '@travel/shared';
import type {
  CreateTripRequest,
  DraftPlanningInput,
  Trip,
  TripList,
  UpdateTripRequest,
  UpdateTripSelectionsRequest,
} from '@travel/shared';
import type { PlanningDraft } from '../../data/planner';
export interface TripDraftApi {
  searchOnline?(cityId: string, keyword: string): Promise<Place[]>;
  listCities(): Promise<Destination[]>;
  listProvinces(): Promise<Destination[]>;
  reverseGeocode(
    longitude: number,
    latitude: number,
  ): Promise<{
    placeName: string;
    cityId: string | null;
    cityAdcode: string | null;
    warnings: unknown[];
  }>;
  getPlaces(cityId: string): Promise<Place[]>;
  previewRoute?(
    input: {
      from: BPlaces.Coordinates;
      to: BPlaces.Coordinates;
      transportMode: BPlaces.RouteMode;
      cityId: string;
    },
    signal: AbortSignal,
  ): Promise<BPlaces.RoutePreview>;
  remove(id: string, expectedRevision: number): Promise<void>;
  generateProposal(input: PlanningInput): Promise<Proposal>;
  applyProposal(id: string, expectedRevision: number, proposalId: string): Promise<Trip>;
  updateSchedule(id: string, expectedRevision: number, days: ScheduleDay[]): Promise<Trip>;
  getState(id: string): Promise<TripStateDocument>;
  listStays(id: string): Promise<TripStayList>;
  getLogistics(id: string): Promise<TripLogistics>;
  replan(id: string, expectedRevision: number, placeIds?: string[]): Promise<Trip>;
  startReplanJob(
    id: string,
    expectedRevision: number,
    placeIds?: string[],
    refine?: boolean,
  ): Promise<TripReplanJob>;
  getReplanJob(id: string, jobId: string, signal?: AbortSignal): Promise<TripReplanJob>;
  cancelReplanJob(id: string, jobId: string): Promise<TripReplanJob>;
  prepareTrip(
    id: string,
    expectedRevision: number,
    placeIds?: string[],
    refine?: boolean,
    signal?: AbortSignal,
  ): Promise<TripReplanJob>;
  applyVerifiedTrip(id: string, planId: string, expectedRevision: number): Promise<Trip>;
  saveTransportTicket(
    id: string,
    input: TransportTicketInput,
    ticketId?: string,
  ): Promise<{ items: TransportTicket[] }>;
  removeTransportTicket(
    id: string,
    ticketId: string,
    expectedRevision: number,
  ): Promise<{ items: TransportTicket[] }>;
  getPackingSuggestions(id: string, signal?: AbortSignal): Promise<PackingSuggestions>;
  getPacking(id: string): Promise<PackingList>;
  addPacking(id: string, input: AddPackingItems): Promise<PackingList>;
  updatePacking(id: string, itemId: string, packed: boolean): Promise<PackingList>;
  removePacking(id: string, itemId: string): Promise<PackingList>;
  searchStayLocations(
    id: string,
    keywords: string,
    signal?: AbortSignal,
  ): Promise<FootprintPlaceSearchResult[]>;
  saveStay(id: string, input: TripStayInput, stayId?: string): Promise<TripStayList>;
  removeStay(id: string, expectedRevision: number, stayId: string): Promise<TripStayList>;
  saveState(id: string, patch: Partial<TripStateDocument>): Promise<TripStateDocument>;
  searchActivityLocations(
    id: string,
    keywords: string,
    signal?: AbortSignal,
  ): Promise<FootprintPlaceSearchResult[]>;
  saveActivity(id: string, input: TripActivityInput, activityId?: string): Promise<Trip>;
  removeActivity(id: string, expectedRevision: number, activityId: string): Promise<Trip>;
  addScenic(id: string, expectedRevision: number, placeId: string, date: string): Promise<Trip>;
  removeScenic(id: string, expectedRevision: number, placeId: string): Promise<Trip>;
  /** 查询行程站点的足迹关联状态；不写数据。 */
  getFootprintLinks(id: string): Promise<TripFootprintsOverview>;
  /** 一键关联足迹；幂等，重复调用只会补齐。 */
  syncFootprints(id: string): Promise<TripFootprintsSyncResult>;

  create(input: CreateTripRequest): Promise<Trip>;
  get(id: string): Promise<Trip>;
  coverOptions?(
    id: string,
    signal: AbortSignal,
    placeIds?: string[],
  ): Promise<{ url: string; placeId: string }[]>;
  list(page?: number, pageSize?: number): Promise<TripList>;
  update(id: string, input: UpdateTripRequest): Promise<Trip>;
  setSelections(id: string, input: UpdateTripSelectionsRequest): Promise<Trip>;
}
export class TripApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

const themeLabels: Record<string, string> = {
  history: '历史文化',
  nature: '园林自然',
  landmark: '城市地标',
  art: '艺术设计',
  family: '亲子体验',
  local: '老街与在地体验',
};

/**
 * B 的目录只提供主题编码与地址；界面需要中文分类和行政区展示字段。
 * 这里做一次展示层适配，不虚构行政区，缺省为空字符串。
 */
function enrichPlace(place: Place): Place {
  const raw = place as Place & { openingHoursText?: string | null };
  return {
    ...place,
    district: raw.district ?? '',
    category: raw.category ?? themeLabels[raw.categories?.[0] ?? ''] ?? '其他',
    sourceUrl: raw.sourceUrl ?? '',
    verifiedAt: raw.verifiedAt ?? '',
    source: String(place.source) === 'provider' ? 'amap' : 'curated',
    openingHours: raw.openingHours ?? raw.openingHoursText ?? null,
  };
}
export function createTripDraftApi(options: {
  getAccessToken: () => string | null | Promise<string | null>;
  baseUrl?: string;
  fetcher?: typeof fetch;
}): TripDraftApi {
  const fetcher = options.fetcher ?? fetch;
  const base = (options.baseUrl ?? '/api').replace(/\/$/, '');
  const resource = (id: string) => `/trips/${encodeURIComponent(id)}`;
  async function request<T>(
    path: string,
    method = 'GET',
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<T> {
    const token = await options.getAccessToken();
    if (!token) throw new TripApiError(401, 'UNAUTHENTICATED', '请先登录后保存行程');
    const response = await fetcher(`${base}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      if (
        response.status === 401 &&
        typeof window !== 'undefined' &&
        (await options.getAccessToken()) === token
      )
        window.dispatchEvent(new Event('travel:unauthenticated'));
      const error =
        payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
      throw new TripApiError(
        response.status,
        typeof error.code === 'string' ? error.code : 'HTTP_ERROR',
        typeof error.message === 'string' ? error.message : '行程请求失败',
        error.details,
      );
    }
    if (response.status === 204) return undefined as T;
    if (!payload || typeof payload !== 'object')
      throw new TripApiError(502, 'INVALID_RESPONSE', '服务器返回了无效的行程响应');
    return payload as T;
  }
  return {
    listCities: async () => {
      const items: Destination[] = [];
      for (let page = 1; ; page++) {
        const result = await request<PageResult<Destination>>(
          `/destinations?level=city&page=${page}&pageSize=100`,
        );
        items.push(...result.items);
        if (!result.items.length || items.length >= result.total) return items;
      }
    },
    searchOnline: async (cityId, keyword) =>
      (await request<Place[]>('/places/search-online', 'POST', { cityId, keyword })).map(
        enrichPlace,
      ),
    listProvinces: async () => {
      const result = await request<PageResult<Destination>>(
        '/destinations?level=province&page=1&pageSize=100',
      );
      return result.items;
    },
    reverseGeocode: (longitude, latitude) =>
      request('/locations/reverse', 'POST', {
        coordinates: { longitude, latitude, coordinateSystem: 'GCJ-02' },
      }),
    previewRoute: (input, signal) =>
      request('/routes/preview', 'POST', { ...input, includePaths: true }, signal),
    remove: (id, expectedRevision) =>
      request<void>(`${resource(id)}?expectedRevision=${expectedRevision}`, 'DELETE'),
    getPlaces: async (cityId) => {
      const items: Place[] = [];
      for (let page = 1; ; page++) {
        const result = await request<PageResult<Place>>(
          `/places?cityId=${encodeURIComponent(cityId)}&page=${page}&pageSize=100`,
        );
        items.push(...result.items.map(enrichPlace));
        if (items.length >= result.total || !result.items.length) return items;
      }
    },
    generateProposal: (input) => request('/recommendations/itinerary', 'POST', input),
    applyProposal: (id, expectedRevision, proposalId) =>
      request(resource(id) + '/apply-proposal', 'POST', { expectedRevision, proposalId }),
    updateSchedule: (id, expectedRevision, days) =>
      request(resource(id) + '/schedule', 'PUT', { expectedRevision, days }),
    getState: (id) => request(resource(id) + '/state'),
    listStays: (id) => request(resource(id) + '/stays'),
    getLogistics: (id) => request(resource(id) + '/logistics'),
    replan: (id, expectedRevision, placeIds) =>
      request(resource(id) + '/replan', 'POST', {
        expectedRevision,
        ...(placeIds ? { placeIds } : {}),
      }),
    startReplanJob: (id, expectedRevision, placeIds, refine = false) =>
      request(resource(id) + '/replan-jobs', 'POST', {
        expectedRevision,
        ...(placeIds ? { placeIds } : {}),
        refine,
      }),
    getReplanJob: (id, jobId, signal) =>
      request(resource(id) + '/replan-jobs/' + encodeURIComponent(jobId), 'GET', undefined, signal),
    cancelReplanJob: (id, jobId) =>
      request(resource(id) + '/replan-jobs/' + encodeURIComponent(jobId) + '/cancel', 'POST', {}),
    prepareTrip: (id, expectedRevision, placeIds, refine = false, signal) =>
      request(
        resource(id) + '/replan-jobs/prepare',
        'POST',
        { expectedRevision, ...(placeIds ? { placeIds } : {}), refine },
        signal,
      ),
    applyVerifiedTrip: (id, planId, expectedRevision) =>
      request(resource(id) + '/verified-plans/' + encodeURIComponent(planId) + '/apply', 'POST', {
        expectedRevision,
      }),
    saveTransportTicket: (id, input, ticketId) =>
      request(
        resource(id) + '/transport-tickets' + (ticketId ? '/' + encodeURIComponent(ticketId) : ''),
        ticketId ? 'PATCH' : 'POST',
        input,
      ),
    removeTransportTicket: (id, ticketId, expectedRevision) =>
      request(
        resource(id) +
          '/transport-tickets/' +
          encodeURIComponent(ticketId) +
          '?expectedRevision=' +
          expectedRevision,
        'DELETE',
      ),
    getPackingSuggestions: (id, signal) =>
      request(resource(id) + '/packing-suggestions', 'GET', undefined, signal),
    getPacking: (id) => request(resource(id) + '/packing-items'),
    addPacking: (id, input) => request(resource(id) + '/packing-items', 'POST', input),
    updatePacking: (id, itemId, packed) =>
      request(resource(id) + '/packing-items/' + encodeURIComponent(itemId), 'PATCH', { packed }),
    removePacking: (id, itemId) =>
      request(resource(id) + '/packing-items/' + encodeURIComponent(itemId), 'DELETE'),
    searchStayLocations: (id, keywords, signal) =>
      request(
        resource(id) + '/stay-locations?keywords=' + encodeURIComponent(keywords),
        'GET',
        undefined,
        signal,
      ),
    saveStay: (id, input, stayId) =>
      request(
        resource(id) + '/stays' + (stayId ? '/' + encodeURIComponent(stayId) : ''),
        stayId ? 'PATCH' : 'POST',
        input,
      ),
    removeStay: (id, expectedRevision, stayId) =>
      request(
        resource(id) +
          '/stays/' +
          encodeURIComponent(stayId) +
          '?expectedRevision=' +
          expectedRevision,
        'DELETE',
      ),
    saveState: (id, patch) => request(resource(id) + '/state', 'PUT', patch),
    searchActivityLocations: (id, keywords, signal) =>
      request(
        `${resource(id)}/activity-locations?keywords=${encodeURIComponent(keywords)}`,
        'GET',
        undefined,
        signal,
      ),
    saveActivity: (id, input, activityId) =>
      request(
        `${resource(id)}/activities${activityId ? `/${encodeURIComponent(activityId)}` : ''}`,
        activityId ? 'PATCH' : 'POST',
        input,
      ),
    removeActivity: (id, expectedRevision, activityId) =>
      request(
        `${resource(id)}/activities/${encodeURIComponent(activityId)}?expectedRevision=${expectedRevision}`,
        'DELETE',
      ),
    addScenic: (id, expectedRevision, placeId, date) =>
      request(`${resource(id)}/scenic-stops`, 'POST', { expectedRevision, placeId, date }),
    removeScenic: (id, expectedRevision, placeId) =>
      request(
        `${resource(id)}/scenic-stops/${encodeURIComponent(placeId)}?expectedRevision=${expectedRevision}`,
        'DELETE',
      ),
    getFootprintLinks: (id) => request(resource(id) + '/footprints'),
    syncFootprints: (id) => request(resource(id) + '/footprints', 'POST'),
    create: (input) => request('/trips', 'POST', input),
    get: (id) => request(resource(id)),
    coverOptions: (id, signal, placeIds) => {
      const query = placeIds?.length ? '?placeIds=' + encodeURIComponent(placeIds.join(',')) : '';
      return request(resource(id) + '/cover-options' + query, 'GET', undefined, signal);
    },
    list: (page = 1, pageSize = 20) => request(`/trips?page=${page}&pageSize=${pageSize}`),
    update: (id, input) => request(resource(id), 'PATCH', input),
    setSelections: (id, input) => request(`${resource(id)}/selections`, 'PUT', input),
  };
}
const themeMap: Record<string, DraftPlanningInput['themes'][number]> = {
  历史文化: 'history',
  园林自然: 'nature',
  城市地标: 'landmark',
  艺术设计: 'art',
  老街与在地体验: 'local',
  亲子体验: 'family',
};
export function toDraftPlanningInput(
  draft: PlanningDraft,
): Omit<DraftPlanningInput, 'selectedPlaceIds'> {
  if (draft.themes.some((theme) => !themeMap[theme])) throw new Error('无法映射景点主题');
  return {
    cityId: draft.cityId,
    startDate: draft.startDate || null,
    endDate: draft.endDate || null,
    themes: [...new Set(draft.themes.map((theme) => themeMap[theme]!))].sort(),
    pace: draft.pace,
    transportMode: draft.transport,
    scheduleMode: 'free',
  };
}
export class DraftSaveError extends Error {
  constructor(
    readonly lastSavedTrip: Trip | null,
    readonly phase: 'create' | 'planning' | 'selections',
    readonly originalError: unknown,
  ) {
    super('草稿未全部保存，请保留已创建的行程 ID，重新读取后继续保存');
  }
}
// 多个 HTTP 请求不是一个事务；向调用方返回最后成功版本，避免失败后重复新建。
export async function savePlanningDraft(
  api: TripDraftApi,
  draft: PlanningDraft,
  title: string,
  existing?: Trip,
  acknowledgeScheduleReset = false,
): Promise<Trip> {
  const planningInput = toDraftPlanningInput(draft);
  let current: Trip | null = existing ?? null;
  let phase: DraftSaveError['phase'] = 'create';
  try {
    if (!current) current = await api.create({ title, cityId: draft.cityId });
    phase = 'planning';
    current = await api.update(current.id, {
      expectedRevision: current.revision,
      title,
      dailyBudget: draft.dailyBudget,
      planningInput,
      acknowledgeScheduleReset,
    });
    phase = 'selections';
    return await api.setSelections(current.id, {
      expectedRevision: current.revision,
      placeIds: draft.selectedPlaceIds,
      acknowledgeScheduleReset,
    });
  } catch (error) {
    throw new DraftSaveError(current, phase, error);
  }
}
// 此入口仅保存输入草稿，不把本地分日结果伪装成服务端 planned 行程。

// 读取服务器 draft 后供 NewTripPage initialState 使用；revision/资源 ID 由调用方持有。
export function fromServerDraft(trip: Trip) {
  if (trip.status !== 'draft') throw new Error('请使用正式行程编辑适配器加载 planned 行程');
  return fromServerTrip(trip);
}
export function fromServerTrip(trip: Trip) {
  const reverse: Record<string, string> = {
    history: '历史文化',
    nature: '园林自然',
    landmark: '城市地标',
    family: '亲子体验',
    art: '艺术设计',
    local: '老街与在地体验',
  };
  if (trip.planningInput.themes.some((theme) => !reverse[theme]))
    throw new Error('当前页面暂不支持此主题，请扩展主题目录后加载');
  return {
    draft: {
      dailyBudget: trip.dailyBudget ?? null,
      cityId: trip.planningInput.cityId,
      startDate: trip.planningInput.startDate ?? '',
      endDate: trip.planningInput.endDate ?? '',
      themes: trip.planningInput.themes.map((theme) => reverse[theme]!),
      pace: trip.planningInput.pace,
      transport: trip.planningInput.transportMode,
      selectedPlaceIds: [...trip.planningInput.selectedPlaceIds],
    },
    trip:
      trip.status === 'planned'
        ? {
            title: trip.title,
            themes: trip.planningInput.themes.map((theme) => reverse[theme]!),
            pace: trip.planningInput.pace,
            transport: trip.planningInput.transportMode,
            updatedAt: trip.updatedAt,
            days: trip.days.map((day) => ({
              date: day.date,
              placeIds: day.items.map((item) => item.placeId),
            })),
            durations: Object.fromEntries(
              trip.days.flatMap((day) =>
                day.items.map((item) => [item.placeId, item.durationMinutes] as const),
              ),
            ),
          }
        : null,
  };
}
