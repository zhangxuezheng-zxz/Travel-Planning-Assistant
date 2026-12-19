import type { ReminderSettings, TransportMode } from '@travel/shared';

// 通用提醒只负责购票与值机。实际发车和行李提醒由各自的设置生成。
import type { TripReminder } from '@travel/shared/trip-logistics';
export {
  buildReminders,
  shiftDate,
  type ReminderTrip,
  type TripReminder,
} from '@travel/shared/trip-logistics';

export function shanghaiDate(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export function defaultReminderSettings(transport: TransportMode): ReminderSettings {
  return {
    enabled: true,
    train: transport === 'transit',
    flight: false,
    saleTime: '08:00',
    departureTime: '09:00',
    departureLeadHours: 2, // 保留服务端存储契约，实际出发提醒使用每张票的提前分钟数。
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

export function downloadReminders(reminders: TripReminder[], filename: string) {
  const url = URL.createObjectURL(
    new Blob([calendarFile(reminders)], { type: 'text/calendar;charset=utf-8' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
