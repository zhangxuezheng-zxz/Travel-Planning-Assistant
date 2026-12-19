import type { Trip } from '@travel/shared';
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
