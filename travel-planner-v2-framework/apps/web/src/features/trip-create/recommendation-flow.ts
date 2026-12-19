import { scheduleGroups } from '@travel/shared/recommendation-engine';
import type { PlanningInput, Trip, RecommendationPlace, Proposal } from '@travel/shared';
import type { PlanningDraft } from '../../data/planner';
import type { TripCreateResult } from './NewTripPage';
import {
  DraftSaveError,
  savePlanningDraft,
  toDraftPlanningInput,
  type TripDraftApi,
} from './trip-draft-client';

// A 注入真实 token 客户端后，可将返回的三个回调直接传给 NewTripPage。
// 闭包保存每次成功返回的资源和版本；异常不自动重建、不覆盖并发修改。
export function createRecommendationFlow(
  api: TripDraftApi,
  initialTrip: Trip | null = null,
  options: { acknowledgeScheduleReset?: () => boolean; places?: RecommendationPlace[] } = {},
) {
  let current = initialTrip;
  let busy = false;
  const proposals = new Map<string, { until: number; pending: Promise<Proposal> }>();
  const inputKey = (input: PlanningInput) =>
    JSON.stringify([
      input.cityId,
      input.startDate,
      input.endDate,
      [...input.themes].sort(),
      input.pace,
      input.transportMode,
      [...input.selectedPlaceIds].sort(),
    ]);
  function prepareInput(input: PlanningInput) {
    input = { ...input, selectedPlaceIds: [...input.selectedPlaceIds].sort() };
    const key = inputKey(input);
    const cached = proposals.get(key);
    if (cached && cached.until > Date.now() + 1500) return cached.pending;
    const entry = { until: Date.now() + 300000, pending: null as unknown as Promise<Proposal> };
    entry.pending = api
      .generateProposal(input)
      .then((proposal) => {
        entry.until = Math.min(entry.until, Date.parse(proposal.expiresAt) || entry.until);
        return { ...proposal, expiresAt: new Date(entry.until).toISOString() };
      })
      .catch((error) => {
        if (proposals.get(key) === entry) proposals.delete(key);
        throw error;
      });
    proposals.set(key, entry);
    if (proposals.size > 4) proposals.delete(proposals.keys().next().value!);
    return entry.pending;
  }
  function prepare(draft: PlanningDraft) {
    return prepareInput({
      ...toDraftPlanningInput(draft),
      startDate: draft.startDate,
      endDate: draft.endDate,
      selectedPlaceIds: draft.selectedPlaceIds,
    });
  }
  async function exclusive<T>(action: () => Promise<T>): Promise<T> {
    if (busy) throw new Error('上一项保存或生成尚未完成，请稍候');
    busy = true;
    try {
      return await action();
    } finally {
      busy = false;
    }
  }
  async function save({ title, draft }: { title: string; draft: PlanningDraft }) {
    try {
      current = await savePlanningDraft(
        api,
        { ...draft, selectedPlaceIds: [...draft.selectedPlaceIds].sort() },
        title,
        current ?? undefined,
        options.acknowledgeScheduleReset?.() ?? false,
      );
    } catch (error) {
      if (error instanceof DraftSaveError && error.lastSavedTrip) current = error.lastSavedTrip;
      throw error;
    }
  }
  const preview = prepare;
  async function generate(draft: PlanningDraft) {
    await save({ title: current?.title ?? '我的旅行', draft });
    return preview(draft);
  }
  async function complete(result: TripCreateResult) {
    let draftSaved = false;
    const draft: PlanningDraft = {
      cityId: result.cityId,
      ...result.planningInput,
      transport: result.planningInput.transportMode,
    };
    const input: PlanningInput = {
      ...toDraftPlanningInput(draft),
      startDate: draft.startDate,
      endDate: draft.endDate,
      selectedPlaceIds: draft.selectedPlaceIds,
    };
    const plan = scheduleGroups(
      options.places ?? [],
      input,
      result.trip.days,
      result.trip.durations,
    );
    if (plan.unassignedPlaceIds.length) throw new Error('当前安排超出容量，请调整后再保存');
    // 已 planned 只允许修改同一输入的每日安排；变更规划条件需先按契约明确重置。
    if (current?.status === 'planned') {
      const key = (p: Trip['planningInput']) =>
        JSON.stringify([
          p.cityId,
          p.startDate,
          p.endDate,
          [...p.themes].sort(),
          p.pace,
          p.transportMode,
          [...p.selectedPlaceIds].sort(),
        ]);
      if (key(current.planningInput) !== key(input)) {
        if (!options.acknowledgeScheduleReset?.())
          throw new Error('更改日期、偏好或景点前，请勾选允许重新规划');
        await save({ title: result.trip.title, draft });
        draftSaved = true;
      }
    }
    if (current?.status === 'planned') {
      if (
        current.title !== result.trip.title ||
        (draft.dailyBudget !== undefined && current.dailyBudget !== draft.dailyBudget)
      )
        current = await api.update(current.id, {
          expectedRevision: current.revision,
          title: result.trip.title,
          dailyBudget: draft.dailyBudget,
        });
    } else {
      if (!draftSaved) await save({ title: result.trip.title, draft });
      const proposal = await prepareInput(input);
      if (proposal.unassignedPlaceIds.length) throw new Error('服务端仍有未安排景点，请重新调整');
      current = await api.applyProposal(current!.id, current!.revision, proposal.proposalId);
    }
    // 读取后仅改标题或直接保存时保留原有时间，不重新计算已保存的安排。
    // 用户修改了游览时长时，即使分日结果不变也要保存新的日程时长。
    const savedDurations = new Map(
      current.days.flatMap((day) =>
        day.items.map((item) => [item.placeId, item.durationMinutes] as const),
      ),
    );
    const durationsChanged = Object.entries(result.trip.durations ?? {}).some(
      ([placeId, minutes]) => savedDurations.get(placeId) !== minutes,
    );
    if (
      !durationsChanged &&
      JSON.stringify(
        current.days.map((day) => ({
          date: day.date,
          placeIds: day.items.map((item) => item.placeId),
        })),
      ) === JSON.stringify(result.trip.days)
    ) {
      return;
    }
    current = await api.updateSchedule(current.id, current.revision, plan.days);
  }
  async function acceptRecommendation({
    proposal,
    draft,
    title,
  }: {
    proposal: Proposal;
    draft: PlanningDraft;
    title: string;
  }) {
    if (proposal.unassignedPlaceIds.length) throw new Error('服务端仍有未安排景点，请重新调整');
    await save({ title, draft });
    if (current?.status === 'draft') {
      current = await api.applyProposal(current.id, current.revision, proposal.proposalId);
    }
  }

  return {
    onPrepareProposal: prepare,
    onPreviewRecommendation: (draft: PlanningDraft) => exclusive(() => preview(draft)),
    onAcceptRecommendation: (input: Parameters<typeof acceptRecommendation>[0]) =>
      exclusive(() => acceptRecommendation(input)),
    onSaveDraft: (input: Parameters<typeof save>[0]) => exclusive(() => save(input)),
    onGenerateProposal: (draft: PlanningDraft) => exclusive(() => generate(draft)),
    onComplete: (result: TripCreateResult) => exclusive(() => complete(result)),
    getCurrentTrip: () => current,
  };
}
