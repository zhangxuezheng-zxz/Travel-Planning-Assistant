import type { Place, ScheduleDay, Trip } from '@travel/shared';
import {
  estimateTransferMinutes,
  paceSettings,
  scheduleGroups,
} from '@travel/shared/recommendation-engine';
import type { LocalDay } from '../../data/planner';
import { formatScheduleMinutes, scheduleMinutes } from './trip-day';

export function scheduleWindow(day: ScheduleDay | undefined) {
  const first = day?.items[0];
  const last = day?.items.at(-1);
  if (!first || !last) return '无景点';
  const end = scheduleMinutes(last.startTime) + last.durationMinutes;
  return `${first.startTime}–${formatScheduleMinutes(end)}`;
}

// 手动编辑只重算有变化的日期。保留未变路段的交通来源、原有空档和用户指定的时间。
function manualSchedule(
  trip: Trip,
  places: Place[],
  order: LocalDay[],
  changedDates: ReadonlySet<string>,
  durations: Readonly<Record<string, number>>,
  starts: Readonly<Record<string, string>>,
) {
  const catalog = new Map(places.map((p) => [p.id, p]));
  const saved = new Map(
    trip.days.flatMap((day) => day.items.map((item) => [item.placeId, item] as const)),
  );
  const rest = paceSettings[trip.planningInput.pace].rest;
  let timeError = '';
  const days = order.map((group, index) => {
    const original = trip.days[index];
    if (!changedDates.has(group.date)) return original;
    let end = 0;
    const items = group.placeIds.map((id, position) => {
      const place = catalog.get(id);
      const item = saved.get(id);
      if (!place || !item) throw new Error('景点资料不完整');
      const previousId = group.placeIds[position - 1];
      const previous = catalog.get(previousId);
      const prior = original.items[item.position - 1];
      const sameLeg =
        !!previous &&
        prior?.placeId === previousId &&
        original.items[item.position]?.placeId === id;
      const travel = sameLeg
        ? item.travelMinutesFromPrevious
        : estimateTransferMinutes(previous ?? null, place, trip.planningInput.transportMode);
      const earliest = position ? end + travel + rest : 0;
      const originalGap = sameLeg
        ? scheduleMinutes(item.startTime) - scheduleMinutes(prior.startTime) - prior.durationMinutes
        : 0;
      const suggested = position
        ? Math.max(earliest, end + originalGap)
        : scheduleMinutes(original.items[0]?.startTime ?? item.startTime);
      const chosen = starts[id];
      const duration = durations[id] ?? item.durationMinutes;
      const start = chosen ? scheduleMinutes(chosen) : suggested;
      if (chosen !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(chosen))
        timeError ||= `请填写${place.name}的开始时间。`;
      if (!Number.isInteger(duration) || duration < 1 || duration > 720)
        timeError ||= `${place.name}的游览时长需为 1–720 分钟。`;
      if (start < earliest)
        timeError ||= `请为交通和休息留出时间，${place.name}最早可在 ${formatScheduleMinutes(earliest)} 开始。`;
      end = start + duration;
      if (end > 1440) timeError ||= `${place.name}超出当天时间，请提前开始或缩短游览时长。`;
      if (place.excursion && group.placeIds.length > 1)
        timeError ||= `${place.name}需要单独安排一天。`;
      return {
        ...item,
        position,
        startTime: formatScheduleMinutes(Math.min(start, 1439)),
        durationMinutes: duration,
        travelMinutesFromPrevious: travel,
        travelTimeSource: sameLeg
          ? item.travelTimeSource
          : position
            ? ('estimate' as const)
            : ('none' as const),
      };
    });
    return { ...original, items };
  });
  return { days, timeError };
}

export function previewScheduleChanges(
  trip: Trip,
  places: Place[],
  order: LocalDay[],
  changedDates: ReadonlySet<string>,
  durations: Readonly<Record<string, number>> = {},
  starts: Readonly<Record<string, string>> = {},
) {
  const { startDate, endDate } = trip.planningInput;
  if (!startDate || !endDate) throw new Error('行程缺少完整日期');
  let days: ScheduleDay[],
    timeError = '';
  let unassigned: string[] = [];
  if (trip.planningInput.scheduleMode === 'free') {
    ({ days, timeError } = manualSchedule(trip, places, order, changedDates, durations, starts));
  } else {
    const groups = order.map((day) =>
      changedDates.has(day.date) ? day : { date: day.date, placeIds: [] },
    );
    const savedDurations = new Map(
      trip.days.flatMap((day) =>
        day.items.map((item) => [item.placeId, item.durationMinutes] as const),
      ),
    );
    const scheduledPlaces = places.map((place) => ({
      ...place,
      suggestedDurationMinutes:
        durations[place.id] ?? savedDurations.get(place.id) ?? place.suggestedDurationMinutes,
    }));
    const plan = scheduleGroups(
      scheduledPlaces,
      {
        ...trip.planningInput,
        startDate,
        endDate,
        selectedPlaceIds: groups.flatMap(({ placeIds }) => placeIds),
      },
      groups,
    );
    days = plan.days.map((day, index) => {
      const original = trip.days[index];
      if (!changedDates.has(day.date)) return original ?? day;
      if (!day.items.length || !original?.items.length) return day;
      const offset =
        scheduleMinutes(original.items[0].startTime) - scheduleMinutes(day.items[0].startTime);
      const items = day.items.map((item) => ({
        ...item,
        startTime: formatScheduleMinutes(scheduleMinutes(item.startTime) + offset),
      }));
      const last = items.at(-1)!;
      const policy = paceSettings[trip.planningInput.pace];
      if (scheduleMinutes(last.startTime) + last.durationMinutes > policy.start + policy.budget) {
        throw new Error('当前出发时间无法容纳调整后的景点安排。');
      }
      return { ...day, items };
    });
    unassigned = plan.unassignedPlaceIds;
  }
  const activityConflicts = (trip.activities ?? [])
    .filter((activity) => {
      const start = scheduleMinutes(activity.startTime);
      const end = start + activity.durationMinutes;
      return days
        .find((day) => day.date === activity.date)
        ?.items.some(
          (item) =>
            start < scheduleMinutes(item.startTime) + item.durationMinutes &&
            end > scheduleMinutes(item.startTime),
        );
    })
    .map((activity) => activity.id);
  return {
    unassigned,
    timeError,
    days,
    activityConflicts,
  };
}

export function dayStartBounds(trip: Trip, date: string) {
  const items = trip.days.find((day) => day.date === date)?.items ?? [];
  const policy = paceSettings[trip.planningInput.pace];
  const free = trip.planningInput.scheduleMode === 'free';
  const first = items[0];
  const last = items.at(-1);
  const duration =
    first && last
      ? scheduleMinutes(last.startTime) + last.durationMinutes - scheduleMinutes(first.startTime)
      : 0;
  return {
    // 不再把 9:00 作为下限；标准模式仍受每日结束时间约束。
    min: '00:00',
    max: formatScheduleMinutes(
      Math.min(1439, (free ? 1440 : policy.start + policy.budget) - duration),
    ),
  };
}

export function changeStopDuration(
  trip: Trip,
  date: string,
  placeId: string,
  durationMinutes: number,
): ScheduleDay[] {
  if (!Number.isInteger(durationMinutes) || durationMinutes < 15 || durationMinutes > 720)
    throw new Error('单个景点游览时长需为 15–720 分钟。');
  const day = trip.days.find((entry) => entry.date === date);
  const index = day?.items.findIndex((item) => item.placeId === placeId) ?? -1;
  if (!day || index < 0) throw new Error('没有找到要修改的景点。');
  const before = day.items[index];
  const delta = durationMinutes - before.durationMinutes;
  const items = day.items.map((item, itemIndex) => {
    if (itemIndex === index) return { ...item, durationMinutes };
    if (itemIndex > index)
      return {
        ...item,
        startTime: formatScheduleMinutes(scheduleMinutes(item.startTime) + delta),
      };
    return item;
  });
  const last = items.at(-1)!;
  const policy = paceSettings[trip.planningInput.pace];
  if (
    scheduleMinutes(last.startTime) + last.durationMinutes >
    (trip.planningInput.scheduleMode === 'free' ? 1440 : policy.start + policy.budget)
  )
    throw new Error('调整后超出当天可用时间，请先缩短其他景点或改出发时间。');
  const conflict = trip.activities?.find(
    (activity) =>
      activity.date === date &&
      items.some((item) => {
        const start = scheduleMinutes(item.startTime);
        const activityStart = scheduleMinutes(activity.startTime);
        return (
          start < activityStart + activity.durationMinutes &&
          activityStart < start + item.durationMinutes
        );
      }),
  );
  if (conflict) throw new Error(`调整后与活动“${conflict.title}”时间冲突，请先调整活动时间。`);
  return trip.days.map((entry) => (entry.date === date ? { ...entry, items } : entry));
}

export function changeDayStart(trip: Trip, date: string, startTime: string): ScheduleDay[] {
  const day = trip.days.find((entry) => entry.date === date);
  if (!day?.items.length) throw new Error('当天没有可调整的景点安排。');
  const bounds = dayStartBounds(trip, date);
  if (
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime) ||
    startTime < bounds.min ||
    startTime > bounds.max
  ) {
    throw new Error(`当天出发时间可选范围为 ${bounds.min}–${bounds.max}。`);
  }
  const offset = scheduleMinutes(startTime) - scheduleMinutes(day.items[0].startTime);
  const items = day.items.map((item) => ({
    ...item,
    startTime: formatScheduleMinutes(scheduleMinutes(item.startTime) + offset),
  }));
  const conflict = trip.activities?.find(
    (activity) =>
      activity.date === date &&
      items.some((item) => {
        const start = scheduleMinutes(item.startTime);
        const activityStart = scheduleMinutes(activity.startTime);
        return (
          start < activityStart + activity.durationMinutes &&
          activityStart < start + item.durationMinutes
        );
      }),
  );
  if (conflict) throw new Error(`调整后与活动“${conflict.title}”时间冲突，请选择其他出发时间。`);
  return trip.days.map((entry) => (entry.date === date ? { ...entry, items } : entry));
}
