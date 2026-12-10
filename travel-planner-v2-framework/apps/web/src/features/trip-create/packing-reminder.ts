import type { PackingReminder, TripPackingItem, Trip } from '@travel/shared';
import type { TripReminder } from './trip-reminders';
/** 红点代表待打包事项，结束的旅行仍保留清单，但不再占用待办提示。 */
export function packingAttention(trip: Trip, now = new Date()): number {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  return trip.status === 'planned' &&
    trip.planningInput.endDate &&
    trip.planningInput.endDate >= today
    ? Math.max(0, trip.packingPendingCount ?? 0)
    : 0;
}
export function buildPackingReminder(
  tripId: string,
  title: string,
  items: TripPackingItem[],
  settings?: PackingReminder,
): TripReminder | null {
  const remaining = items.filter((item) => !item.packed);
  if (
    !settings?.enabled ||
    !settings.remindAt ||
    !Number.isFinite(Date.parse(settings.remindAt)) ||
    !remaining.length
  )
    return null;
  return {
    id: `${tripId}:packing-checklist:${settings.remindAt}`,
    tripId,
    kind: 'packing',
    due: settings.remindAt,
    title: `${title} · 行李打包提醒`,
    detail: `还有 ${remaining.length} 件未装好：${remaining
      .slice(0, 6)
      .map((item) => item.label)
      .join('、')}${remaining.length > 6 ? '等' : ''}。`,
  };
}
export function shanghaiReminderInput(date: string) {
  return new Date(Date.parse(date) + 8 * 3600000).toISOString().slice(0, 16);
}
