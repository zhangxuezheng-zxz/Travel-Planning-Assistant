const DAY = 86400000;
const policy = {
  relaxed: { start: 600, end: 1080, count: 2, rest: 30 },
  standard: { start: 540, end: 1080, count: 3, rest: 15 },
  intensive: { start: 480, end: 1080, count: 4, rest: 10 },
};
const clock = (n) =>
  String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
const minutes = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
function point(p) {
  const c = p?.coordinates ?? p?.location ?? p;
  return c && Number.isFinite(c.longitude) && Number.isFinite(c.latitude) ? c : null;
}
function distance(a, b) {
  a = point(a);
  b = point(b);
  if (!a || !b) return null;
  const rad = (v) => (v * Math.PI) / 180;
  const h =
    Math.sin(rad(b.latitude - a.latitude) / 2) ** 2 +
    Math.cos(rad(a.latitude)) *
      Math.cos(rad(b.latitude)) *
      Math.sin(rad(b.longitude - a.longitude) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
}
function journeyMinutes(a, b, mode) {
  const km = distance(a, b);
  if (km === null) return null;
  return Math.max(
    1,
    Math.ceil((km * 1350) / ({ walking: 70, transit: 350, driving: 500 }[mode] ?? 350)) +
      (mode === 'transit' ? 15 : mode === 'driving' ? 10 : 0),
  );
}
/** 容量约束的空间二分：分组使用真实经纬度，组内从最近邻串联。缺坐标时保留稳定顺序。 */
function spatialGroups(places, days, count = 4) {
  if (!places.length || days < 1) return [];
  const k = Math.min(days, places.length);
  const capacity = Math.max(count, Math.ceil(places.length / k));
  const original = new Map(places.map((p, i) => [p.id, i]));
  function split(items, n) {
    if (n === 1) return [items];
    const leftGroups = Math.floor(n / 2);
    const located = items.filter(point);
    const extent = (axis) =>
      located.length
        ? Math.max(...located.map((p) => point(p)[axis])) -
          Math.min(...located.map((p) => point(p)[axis]))
        : 0;
    const meanLat = located.length
      ? located.reduce((s, p) => s + point(p).latitude, 0) / located.length
      : 0;
    const axis =
      extent('longitude') * Math.cos((meanLat * Math.PI) / 180) >= extent('latitude')
        ? 'longitude'
        : 'latitude';
    const sorted = [...items].sort((a, b) => {
      const pa = point(a),
        pb = point(b);
      return pa && pb ? pa[axis] - pb[axis] || a.id.localeCompare(b.id) : pa ? -1 : pb ? 1 : 0;
    });
    const low = Math.max(leftGroups, sorted.length - (n - leftGroups) * capacity);
    const high = Math.min(sorted.length - (n - leftGroups), leftGroups * capacity);
    const target = (sorted.length * leftGroups) / n;
    let cut = Math.max(low, Math.min(high, Math.round(target))),
      gap = -1;
    for (let i = low; i <= high; i++) {
      const a = point(sorted[i - 1]),
        b = point(sorted[i]);
      const candidate = a && b ? Math.abs(a[axis] - b[axis]) : 0;
      if (
        candidate > gap + 1e-9 ||
        (Math.abs(candidate - gap) < 1e-9 && Math.abs(i - target) < Math.abs(cut - target))
      ) {
        gap = candidate;
        cut = i;
      }
    }
    return [
      ...split(sorted.slice(0, cut), leftGroups),
      ...split(sorted.slice(cut), n - leftGroups),
    ];
  }
  const groups = split(places, k).sort(
    (a, b) =>
      Math.min(...a.map((p) => original.get(p.id))) - Math.min(...b.map((p) => original.get(p.id))),
  );
  // 每日容量不足仍保留所有景点，由排程器明确报未安排，不能静默丢弃。
  return groups.map((group) => {
    const pending = [...group].sort((a, b) => original.get(a.id) - original.get(b.id)),
      ordered = [];
    while (pending.length) {
      let index = 0;
      if (ordered.length) {
        let best = Infinity;
        for (let i = 0; i < pending.length; i++) {
          const cost = distance(ordered.at(-1), pending[i]) ?? Infinity;
          if (cost < best) {
            best = cost;
            index = i;
          }
        }
      }
      ordered.push(pending.splice(index, 1)[0]);
    }
    return ordered;
  });
}
function dates(start, end) {
  if (!start || !end) return [];
  const result = [];
  for (
    let day = Date.parse(start + 'T00:00:00Z');
    day <= Date.parse(end + 'T00:00:00Z');
    day += DAY
  )
    result.push(new Date(day).toISOString().slice(0, 10));
  return result;
}
function departureStay(stays, date, firstDate) {
  // 换酒店当天从前一晚酒店出发；退房日仍有效。首日使用当日预订酒店作为出发基地。
  return (
    stays.find(
      (s) => s.checkInDate && s.checkOutDate && s.checkInDate < date && date <= s.checkOutDate,
    ) ??
    (date === firstDate
      ? stays.find((s) => s.checkInDate === date && s.checkOutDate > date)
      : null) ??
    null
  );
}
function dayWindows(trip, tickets = [], stays = []) {
  const cfg = policy[trip.planningInput.pace];
  const free = trip.planningInput.scheduleMode === 'free';
  return dates(trip.planningInput.startDate, trip.planningInput.endDate).map((date) => {
    const midnight = Date.parse(date + 'T00:00:00+08:00');
    const day = {
      date,
      // 首站游览时刻不是酒店出发下限；自由模式允许为酒店接驳提前出发。
      start: free ? 0 : cfg.start,
      end: free ? 1440 : cfg.end,
      arrivalFloor: 0,
      departureLimit: 1440,
      blocked: [],
      origin: departureStay(stays, date, trip.planningInput.startDate),
      firstTransferMinutes: null,
      conflicts: [],
      warnings: [],
    };
    for (const ticket of tickets) {
      const dep = (Date.parse(ticket.departureAt) - midnight) / 60000;
      const arr = (Date.parse(ticket.arrivalAt) - midnight) / 60000;
      const label = ticket.number + ' ' + ticket.departureStation + ' → ' + ticket.arrivalStation;
      if (ticket.role === 'arrival') {
        day.arrivalFloor = Math.max(day.arrivalFloor, Math.ceil(arr + ticket.bufferMinutes));
        day.start = Math.max(day.start, day.arrivalFloor);
      } else if (ticket.role === 'departure') {
        day.departureLimit = Math.min(day.departureLimit, Math.floor(dep - ticket.bufferMinutes));
        day.end = Math.min(day.end, day.departureLimit);
      } else if (dep - ticket.bufferMinutes < 1440 && arr + ticket.bufferMinutes > 0)
        day.blocked.push({
          start: Math.max(0, dep - ticket.bufferMinutes),
          end: Math.min(1440, arr + ticket.bufferMinutes),
          label,
        });
    }
    for (const a of trip.activities ?? [])
      if (a.date === date)
        day.blocked.push({
          start: minutes(a.startTime),
          end: minutes(a.startTime) + a.durationMinutes,
          label: '活动：' + a.title,
          activityId: a.id,
        });
    day.start = Math.max(0, Math.min(1440, day.start));
    day.end = Math.max(day.start, Math.min(1440, day.end));
    if (day.end === day.start) day.warnings.push('交通票占用当天可用时间，当天不安排游览。');
    if (!day.origin) day.warnings.push('未安排当天出发酒店，首段交通尚未计入。');
    else if (!day.origin.location)
      day.warnings.push('出发酒店尚未定位，请补选高德地点后计算首段交通。');
    return day;
  });
}
function logisticsDetails(trip, places, tickets = [], stays = []) {
  const byId = new Map(places.map((p) => [p.id, p]));
  const days = dayWindows(trip, tickets, stays);
  for (const day of days) {
    const scenic = trip.days.find((d) => d.date === day.date)?.items ?? [];
    const visits = [
      ...scenic.map((i) => ({
        start: minutes(i.startTime),
        end: minutes(i.startTime) + i.durationMinutes,
        name: byId.get(i.placeId)?.name ?? '景点',
        place: byId.get(i.placeId),
        activity: false,
        id: i.placeId,
        transfer: i.travelMinutesFromPrevious ?? 0,
      })),
      ...(trip.activities ?? [])
        .filter((a) => a.date === day.date)
        .map((a) => ({
          start: minutes(a.startTime),
          end: minutes(a.startTime) + a.durationMinutes,
          name: a.title,
          place: a,
          activity: true,
          id: a.id,
          transfer: 0,
        })),
    ].sort((a, b) => a.start - b.start);
    if (day.origin?.location && visits[0])
      day.firstTransferMinutes = journeyMinutes(
        day.origin.location,
        visits[0].place,
        trip.planningInput.transportMode,
      );
    for (const [index, visit] of visits.entries()) {
      // 用户可安排晚餐、夜游；节奏预算只限制自动景点，活动仍受真实交通票约束。
      if (visit.start < day.arrivalFloor || visit.end > day.departureLimit)
        day.conflicts.push(visit.name + '超出交通票允许的游览时段，请预留进出站时间。');
      else if (!visit.activity && (visit.start < day.start || visit.end > day.end))
        day.conflicts.push(visit.name + '超出当前节奏的游览时段，可调整时间或开启自由安排。');
      for (const block of day.blocked) {
        if (visit.activity && block.activityId === visit.id) continue;
        if (visit.start < block.end && block.start < visit.end)
          day.conflicts.push(visit.name + '与' + block.label + '时间冲突。');
        else {
          const travel = index === 0 ? (day.firstTransferMinutes ?? 0) : visit.transfer;
          if (travel > 0 && visit.start - travel < block.end && block.start < visit.start)
            day.conflicts.push('到' + visit.name + '的交通与' + block.label + '时间冲突。');
        }
      }
    }
    if (
      visits[0] &&
      day.firstTransferMinutes !== null &&
      visits[0].start < day.start + day.firstTransferMinutes
    )
      day.conflicts.push(
        '酒店到首站需预留约' + day.firstTransferMinutes + '分钟，请调整首站时间。',
      );
    for (let i = 0; i < tickets.length; i++)
      for (let j = i + 1; j < tickets.length; j++) {
        const a = tickets[i],
          b = tickets[j];
        const start = Math.max(Date.parse(a.departureAt), Date.parse(b.departureAt));
        const end = Math.min(Date.parse(a.arrivalAt), Date.parse(b.arrivalAt));
        const midnight = Date.parse(day.date + 'T00:00:00+08:00');
        if (start < end && start < midnight + DAY && end > midnight)
          day.conflicts.push('交通票' + a.number + '与' + b.number + '乘坐时间重叠，请核对。');
      }
  }
  return { tickets, days };
}
/** 重排只使用明确标注的距离估算；不把估算冒充实时路线。活动固定在用户设置的时刻。 */
function planWithLogistics(trip, places, tickets = [], stays = []) {
  const cfg = policy[trip.planningInput.pace];
  const byId = new Map(places.map((p) => [p.id, p]));
  const selected = trip.planningInput.selectedPlaceIds.map((id) => byId.get(id)).filter(Boolean);
  const windows = dayWindows(trip, tickets, stays);
  const days = windows.map((w) => ({ date: w.date, items: [] }));
  const groups = spatialGroups(selected, days.length, cfg.count);
  const unassigned = trip.planningInput.selectedPlaceIds.filter((id) => !byId.has(id));
  for (const [groupIndex, group] of groups.entries()) {
    const pending = [...group],
      ordered = [];
    let lastPoint = windows[groupIndex]?.origin?.location;
    while (pending.length) {
      let index = 0,
        best = Infinity;
      if (lastPoint)
        for (let i = 0; i < pending.length; i++) {
          const cost = distance(lastPoint, pending[i]) ?? Infinity;
          if (cost < best) {
            best = cost;
            index = i;
          }
        }
      const next = pending.splice(index, 1)[0];
      ordered.push(next);
      lastPoint = point(next);
    }
    for (const place of ordered) {
      const preferred = days
        .map((d, i) => ({
          d,
          i,
          cost:
            i === groupIndex
              ? -1
              : Math.min(
                  ...d.items.map((item) => distance(byId.get(item.placeId), place) ?? 1e6),
                  1e5,
                ),
        }))
        .sort((a, b) => a.cost - b.cost || a.i - b.i);
      let assigned = false;
      for (const { d, i } of preferred) {
        const w = windows[i],
          prev = d.items.at(-1);
        if (d.items.length >= cfg.count) continue;
        const transfer = prev
          ? (journeyMinutes(byId.get(prev.placeId), place, trip.planningInput.transportMode) ?? 45)
          : w.origin?.location
            ? (journeyMinutes(w.origin.location, place, trip.planningInput.transportMode) ?? 0)
            : 0;
        let travelStart = prev
          ? minutes(prev.startTime) + prev.durationMinutes + cfg.rest
          : w.start;
        let start = travelStart + transfer;
        const duration = place.suggestedDurationMinutes;
        for (const block of [...w.blocked].sort((a, b) => a.start - b.start))
          if (travelStart < block.end && start + duration > block.start) {
            travelStart = block.end + cfg.rest;
            start = travelStart + transfer;
          }
        if (start + duration > w.end || start >= 1440) continue;
        d.items.push({
          placeId: place.id,
          position: d.items.length,
          startTime: clock(start),
          durationMinutes: duration,
          travelMinutesFromPrevious: prev ? transfer : 0,
          travelTimeSource: prev ? 'estimate' : 'none',
          reason:
            '按真实坐标聚类分天，已考虑交通票时间；' +
            (w.origin?.location ? '已预留酒店首段。' : '未定位出发酒店，首段交通待补。') +
            '交通为距离估算，请核对高德实际路线。',
        });
        assigned = true;
        break;
      }
      if (!assigned) unassigned.push(place.id);
    }
  }
  return { days, unassignedPlaceIds: unassigned };
}
function ticketReminders(tripId, tickets) {
  return tickets
    .filter((t) => t.reminderEnabled && !t.reminderCompleted && !t.completed)
    .map((t) => {
      const due = new Date(Date.parse(t.departureAt) - t.reminderLeadMinutes * 60000).toISOString();
      return {
        id: tripId + ':transport:' + t.id + ':' + due,
        tripId,
        kind: 'transport-departure',
        due,
        title: (t.type === 'train' ? '火车' : '航班') + ' ' + t.number + ' · 出发提醒',
        detail:
          t.departureAt.slice(5, 10) +
          ' ' +
          t.departureAt.slice(11, 16) +
          ' 出发，' +
          t.departureStation +
          ' → ' +
          t.arrivalStation +
          '，请核对车票并提前进站或值机。',
      };
    });
}
function shiftDate(date, days) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
}
function buildReminders(trip, settings) {
  if (
    !settings.enabled ||
    !/^\d{4}-\d{2}-\d{2}$/.test(trip.startDate) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(trip.endDate)
  )
    return [];
  const result = [];
  const add = (kind, date, time, title, detail) => {
    const due = new Date(`${date}T${time}:00+08:00`).toISOString();
    result.push({ id: `${trip.id}:${kind}:${due}`, title, due, detail, kind, tripId: trip.id });
  };
  if (settings.train) {
    add(
      'ticket-out',
      shiftDate(trip.startDate, -14),
      settings.saleTime,
      `${trip.destination}之旅 · 去程火车票`,
      '按通常 15 天预售期（含出发当日）推算；具体起售时间以 12306 和出发站为准。',
    );
    add(
      'ticket-back',
      shiftDate(trip.endDate, -14),
      settings.saleTime,
      `${trip.destination}之旅 · 返程火车票`,
      '返程车票也按返程日期单独计算，请核对出发站起售时间。',
    );
  }
  if (settings.flight) {
    add(
      'flight-ticket-out',
      shiftDate(trip.startDate, -settings.flightTicketLeadDays),
      settings.saleTime,
      `${trip.destination}之旅 · 去程机票`,
      `按你设置的提前 ${settings.flightTicketLeadDays} 天提醒；航班销售时间以航空公司为准。`,
    );
    add(
      'flight-ticket-back',
      shiftDate(trip.endDate, -settings.flightTicketLeadDays),
      settings.saleTime,
      `${trip.destination}之旅 · 返程机票`,
      `按你设置的提前 ${settings.flightTicketLeadDays} 天提醒；请核对返程航班时间。`,
    );
    const checkIn = new Date(
      new Date(`${trip.startDate}T${settings.departureTime}:00+08:00`).getTime() -
        settings.checkInLeadMinutes * 60000,
    );
    result.push({
      id: `${trip.id}:flight-checkin:${checkIn.toISOString()}`,
      tripId: trip.id,
      kind: 'flight-checkin',
      title: `${trip.destination}之旅 · 核对值机与登机`,
      due: checkIn.toISOString(),
      detail: `计划 ${settings.departureTime} 起飞，提前 ${settings.checkInLeadMinutes} 分钟提醒；请以航空公司公布的值机、托运和登机截止时间为准。`,
    });
  }
  return result.sort((first, second) => first.due.localeCompare(second.due));
}

module.exports = {
  buildReminders,
  shiftDate,
  distance,
  journeyMinutes,
  spatialGroups,
  departureStay,
  dayWindows,
  logisticsDetails,
  planWithLogistics,
  ticketReminders,
};
