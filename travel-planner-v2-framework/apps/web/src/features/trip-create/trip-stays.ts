import type { TripStay } from '@travel/shared';

export function nextStayDate(date: string) {
  const value = Date.parse(date);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(value)
    ? new Date(value + 86400000).toISOString().slice(0, 10)
    : '';
}
export function stayForNight(stay: TripStay, date: string) {
  return (
    !!stay.checkInDate &&
    !!stay.checkOutDate &&
    stay.checkInDate <= date &&
    date < stay.checkOutDate
  );
}
