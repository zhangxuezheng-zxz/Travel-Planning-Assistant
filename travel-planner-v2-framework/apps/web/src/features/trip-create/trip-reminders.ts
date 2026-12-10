import type { ReminderSettings, TransportMode } from '@travel/shared';

/**
 * 行李清单与出行提醒（改编自 liuyan 分支 V1 的 tripReminders.ts）。
 *
 * 与 V1 的差异：Trip 改用 v2 模型（cityId/标题/英文主题码/单一交通方式），
 * 行李清单改为「季节 + 主题 + 常用物品」，不再强依赖实时天气接口。
 * 提醒设置统一存到服务端 trip_state.reminders，不再使用 localStorage 作为主存储。
 */

export type ReminderTrip = {
  id: string;
  destination: string;
  startDate: string;
  endDate: string;
  themes: string[];
  transport: TransportMode;
};

export type TripReminder = {
  id: string;
  title: string;
  due: string;
  detail: string;
  kind:
    | 'ticket-out'
    | 'ticket-back'
    | 'flight-ticket-out'
    | 'flight-ticket-back'
    | 'packing'
    | 'departure'
    | 'flight-checkin'
    | 'transport-departure';
  tripId: string;
};

export type PackingItem = { id: string; title: string; reason: string };

const dayLength = 86400000;

export function shanghaiDate(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function shiftDate(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * dayLength).toISOString().slice(0, 10);
}

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export function defaultReminderSettings(transport: TransportMode): ReminderSettings {
  return {
    enabled: true,
    train: transport === 'transit',
    flight: false,
    saleTime: '08:00',
    departureTime: '09:00',
    departureLeadHours: 2,
    flightTicketLeadDays: 30,
    checkInLeadMinutes: 120,
    completed: [],
  };
}

/** 将服务端存储的提醒设置与默认值合并；未配置或字段非法时回退默认值。 */
export function readReminderSettings(
  value: ReminderSettings | null | undefined,
  transport: TransportMode,
): ReminderSettings {
  const defaults = defaultReminderSettings(transport);
  const source: Partial<ReminderSettings> = value && typeof value === 'object' ? value : {};
  return {
    enabled: typeof source.enabled === 'boolean' ? source.enabled : defaults.enabled,
    train: typeof source.train === 'boolean' ? source.train : defaults.train,
    flight: typeof source.flight === 'boolean' ? source.flight : defaults.flight,
    saleTime: TIME_PATTERN.test(source.saleTime ?? '') ? source.saleTime! : defaults.saleTime,
    departureTime: TIME_PATTERN.test(source.departureTime ?? '')
      ? source.departureTime!
      : defaults.departureTime,
    departureLeadHours: [1, 2, 3, 4].includes(Number(source.departureLeadHours))
      ? Number(source.departureLeadHours)
      : defaults.departureLeadHours,
    flightTicketLeadDays:
      Number.isInteger(source.flightTicketLeadDays) &&
      Number(source.flightTicketLeadDays) >= 1 &&
      Number(source.flightTicketLeadDays) <= 180
        ? Number(source.flightTicketLeadDays)
        : defaults.flightTicketLeadDays,
    checkInLeadMinutes: [60, 90, 120, 180, 240].includes(Number(source.checkInLeadMinutes))
      ? Number(source.checkInLeadMinutes)
      : defaults.checkInLeadMinutes,
    completed: Array.isArray(source.completed)
      ? source.completed.filter((item): item is string => typeof item === 'string')
      : [],
  };
}

function legacyReminderKey(destination: string, startDate: string): string {
  return `wander-reminders:${destination}:${startDate}`;
}

/** 读取旧 localStorage 提醒设置；不存在或非法时返回 null。 */
export function readLegacyReminderSettings(
  destination: string,
  startDate: string,
  transport: TransportMode,
): ReminderSettings | null {
  try {
    const raw = localStorage.getItem(legacyReminderKey(destination, startDate));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return readReminderSettings(parsed as ReminderSettings, transport);
  } catch {
    return null;
  }
}

/** 迁移成功后才删除旧 key；删除失败不应影响迁移结果。 */
export function deleteLegacyReminderSettings(destination: string, startDate: string): void {
  try {
    localStorage.removeItem(legacyReminderKey(destination, startDate));
  } catch {
    /* 删除失败保留旧数据，不影响服务端已保存的新数据。 */
  }
}

export function buildReminders(trip: ReminderTrip, settings: ReminderSettings): TripReminder[] {
  if (
    !settings.enabled ||
    !/^\d{4}-\d{2}-\d{2}$/.test(trip.startDate) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(trip.endDate)
  )
    return [];
  const result: TripReminder[] = [];
  const add = (
    kind: TripReminder['kind'],
    date: string,
    time: string,
    title: string,
    detail: string,
  ) => {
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
  add(
    'packing',
    shiftDate(trip.startDate, -1),
    '20:00',
    `${trip.destination}之旅 · 出发前整理`,
    '核对证件、车票、住宿与行李清单。',
  );
  const departure = new Date(
    new Date(`${trip.startDate}T${settings.departureTime}:00+08:00`).getTime() -
      settings.departureLeadHours * 3600000,
  );
  result.push({
    id: `${trip.id}:departure:${departure.toISOString()}`,
    tripId: trip.id,
    kind: 'departure',
    title: `${trip.destination}之旅 · 准备出发`,
    due: departure.toISOString(),
    detail: `计划 ${settings.departureTime} 出发，提前 ${settings.departureLeadHours} 小时提醒；请预留到站、安检与前往交通枢纽的时间。`,
  });
  return result.sort((first, second) => first.due.localeCompare(second.due));
}

export function packingSuggestions(trip: ReminderTrip, now?: Date): PackingItem[] {
  const travelMonth = /^\d{4}-\d{2}-\d{2}$/.test(trip.startDate)
    ? new Date(`${trip.startDate}T12:00:00Z`)
    : null;
  const month = (now ?? travelMonth ?? new Date()).getMonth() + 1;
  const result: PackingItem[] = [];
  if ([6, 7, 8].includes(month))
    result.push({
      id: 'sun',
      title: '遮阳帽、防晒与补水',
      reason: '夏季出行注意防晒，户外及时补水。',
    });
  if ([12, 1, 2].includes(month))
    result.push({
      id: 'warm',
      title: '保暖衣物',
      reason: '冬季出行注意保暖，尤其是早晚温差大的时候。',
    });
  if ([3, 4, 5, 9, 10, 11].includes(month))
    result.push({
      id: 'layers',
      title: '外套与分层衣物',
      reason: '春秋昼夜温差大，备一件外套方便增减。',
    });
  if (trip.themes.includes('nature'))
    result.push({
      id: 'mosquito',
      title: '户外防蚊用品',
      reason: '前往自然/户外环境建议准备防蚊，尤其是夏季。',
    });
  return result;
}

function escapeCalendar(value: string) {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

export function calendarFile(reminders: TripReminder[], now = new Date()): string {
  const stamp = (date: string) => date.replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//WANDER//Trip Reminders//ZH',
    'CALSCALE:GREGORIAN',
  ];
  for (const reminder of reminders)
    lines.push(
      'BEGIN:VEVENT',
      `UID:${reminder.id.replace(/:/g, '-')}@wander.local`,
      `DTSTAMP:${stamp(now.toISOString())}`,
      `DTSTART:${stamp(reminder.due)}`,
      'DURATION:PT10M',
      `SUMMARY:${escapeCalendar(reminder.title)}`,
      `DESCRIPTION:${escapeCalendar(reminder.detail)}`,
      'BEGIN:VALARM',
      'TRIGGER:PT0S',
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeCalendar(reminder.title)}`,
      'END:VALARM',
      'END:VEVENT',
    );
  lines.push('END:VCALENDAR');
  const encoder = new TextEncoder();
  return (
    lines
      .map((line) => {
        let folded = '';
        let bytes = 0;
        for (const character of line) {
          const size = encoder.encode(character).length;
          if (bytes + size > 73) {
            folded += '\r\n ';
            bytes = 1;
          }
          folded += character;
          bytes += size;
        }
        return folded;
      })
      .join('\r\n') + '\r\n'
  );
}
