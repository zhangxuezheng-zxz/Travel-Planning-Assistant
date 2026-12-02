import type { PackingReminder, TripPackingItem } from '@travel/shared';
import type { TripReminder } from './trip-reminders';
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
