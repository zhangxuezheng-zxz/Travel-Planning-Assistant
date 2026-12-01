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
) {
  const { startDate, endDate } = trip.planningInput;
  if (!startDate || !endDate) throw new Error('行程缺少完整日期');
  const groups = order.map((day) =>
    changedDates.has(day.date) ? day : { date: day.date, placeIds: [] },
  );
  const plan = scheduleGroups(
    places,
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
    if (scheduleMinutes(last.startTime) + last.durationMinutes > policy.start + policy.budget) {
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
  const first = items[0];
  const last = items.at(-1);
  const duration =
    first && last
      ? scheduleMinutes(last.startTime) + last.durationMinutes - scheduleMinutes(first.startTime)
      : 0;
  return {
    min: formatScheduleMinutes(policy.start),
    max: formatScheduleMinutes(policy.start + policy.budget - duration),
  };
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
