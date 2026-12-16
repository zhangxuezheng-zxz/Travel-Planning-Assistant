import type { ScheduleDay, Trip, TripLogistics } from '@travel/shared';
type Window = TripLogistics['days'][number];
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const clock = (n: number) =>
  String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');

// 只使用已核实的原路线。倒推最迟可开始时间，再正推，尽量保留原时刻。
export function repairDay(
  day: ScheduleDay,
  activities: Trip['activities'],
  context: Window,
  rest: number,
  accepts: (id: string, time: string, duration: number) => boolean,
) {
  if (
    !context.travelComplete ||
    !context.legs ||
    day.date !== context.date ||
    !day.items.length ||
    context.conflicts.some((message) => message.startsWith('交通票') && message.includes('重叠'))
  )
    return null;
  const stops = [
    ...day.items.map((item) => ({
      item,
      at: minutes(item.startTime),
      length: item.durationMinutes,
    })),
    ...(activities ?? [])
      .filter((a) => a.date === day.date)
      .map((a) => ({ item: null, at: minutes(a.startTime), length: a.durationMinutes })),
  ].sort((a, b) => a.at - b.at);
  const legs = context.legs.filter((l) => l.kind !== 'return');
  const origin = Boolean(context.origin?.location);
  const travelTo = (index: number) => legs[origin ? index : index - 1]?.durationMinutes ?? 0;
  if (legs.length !== stops.length - 1 + Number(origin)) return null;
  const blocks = context.blocked.filter((b) => !b.activityId).sort((a, b) => b.start - a.start);
  const free = (start: number, duration: number) =>
    !blocks.some((b) => start < b.end && start + duration > b.start);
  const before = (end: number, duration: number) => {
    if (!duration) return end;
    let t = end - duration;
    for (const b of blocks) {
      if (t < b.end && t + duration > b.start) t = b.start - duration;
    }
    return Math.floor(t);
  };
  const floor = context.arrivalFloor ?? 0,
    limit = context.departureLimit ?? 1440;
  const home = context.returnTransferMinutes ?? 0;
  const latest: number[] = [];
  let deadline = before(stops.at(-1)?.item ? context.end : limit, home);
  let nextScenic = Infinity;
  for (let i = stops.length - 1; i >= 0; i--) {
    const { item, at, length } = stops[i]!;
    const last = Math.min(deadline, item ? Math.min(context.end, nextScenic) : limit) - length;
    let start = item ? last : at;
    if (item) {
      while (
        start >= context.start &&
        (!free(start, length) || !accepts(item.placeId, clock(start), length))
      )
        start--;
      if (start < context.start) return null;
      nextScenic = start - item.travelMinutesFromPrevious - rest;
    } else if (start > last || start < floor || !free(start, length)) return null;
    latest[i] = start;
    deadline = before(start, travelTo(i)) - (i && item && stops[i - 1]?.item ? rest : 0);
  }
  let ready = origin ? Math.max(floor, stops[0]?.item ? context.start - 60 : 0) : floor;
  let scenicEnd: number | undefined;
  const items: ScheduleDay['items'] = [];
  for (const [i, { item, at, length }] of stops.entries()) {
    const travel = travelTo(i);
    if (i && item && stops[i - 1]?.item) ready += rest;
    const max = latest[i]!;
    if (!item) {
      if (before(at, travel) < ready) return null;
      ready = at + length;
      continue;
    }
    const min = Math.max(
      context.start,
      ready + travel,
      scenicEnd === undefined ? 0 : scenicEnd + rest + item.travelMinutesFromPrevious,
    );
    if (min > max) return null;
    let start = Math.min(max, Math.max(at, min));
    const fits = (t: number) =>
      free(t, length) && before(t, travel) >= ready && accepts(item.placeId, clock(t), length);
    while (start < max && !fits(start)) start++;
    if (!fits(start)) return null;
    items.push({ ...item, startTime: clock(start) });
    ready = scenicEnd = start + length;
  }
  if (!items.some((item, i) => item.startTime !== day.items[i]?.startTime)) return null;
  return { ...day, items };
}
