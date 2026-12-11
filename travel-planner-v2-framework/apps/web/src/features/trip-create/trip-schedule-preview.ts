import type { Place, ScheduleDay, Trip } from '@travel/shared';
import { paceSettings, scheduleGroups } from '@travel/shared/recommendation-engine';
import type { LocalDay } from '../../data/planner';
import { formatScheduleMinutes, scheduleMinutes } from './trip-day';

export function scheduleWindow(day: ScheduleDay | undefined) {
  const first = day?.items[0];
  const last = day?.items.at(-1);
  if (!first || !last) return '无景点';
  const end = scheduleMinutes(last.startTime) + last.durationMinutes;
  return `${first.startTime}–${formatScheduleMinutes(end)}`;
}

export function previewScheduleChanges(
  trip: Trip,
  places: Place[],
  order: LocalDay[],
  changedDates: ReadonlySet<string>,
  durations: Readonly<Record<string, number>> = {},
) {
  const { startDate, endDate } = trip.planningInput;
  if (!startDate || !endDate) throw new Error('行程缺少完整日期');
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
  const days = plan.days.map((day, index) => {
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
    if (
      trip.planningInput.scheduleMode !== 'free' &&
      scheduleMinutes(last.startTime) + last.durationMinutes > policy.start + policy.budget
    ) {
      throw new Error('当前出发时间无法容纳调整后的景点安排。');
    }
    return { ...day, items };
  });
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
    unassigned: plan.unassignedPlaceIds,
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
