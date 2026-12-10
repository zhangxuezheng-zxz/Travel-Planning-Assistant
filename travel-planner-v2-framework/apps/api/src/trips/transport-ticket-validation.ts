import type { TransportTicketInput } from '@travel/shared' with { 'resolution-mode': 'import' };
import { ApiError } from '../common/api-error';
import { rejectUnknownFields, requiredString } from '../common/json-body.pipe';

function invalid(message: string): never {
  throw new ApiError('VALIDATION_ERROR', message, 400);
}
function integer(value: unknown, max: number, field: string) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > max)
    invalid(field + '超出允许范围');
  return value;
}
function timestamp(value: unknown) {
  if (
    typeof value !== 'string' ||
    value.startsWith('0000-') ||
    !/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d:00\+08:00$/.test(value)
  )
    invalid('出发与到达时间需包含有效日期、时间和北京时间时区');
  const ms = Date.parse(value);
  if (
    !Number.isFinite(ms) ||
    new Date(ms + 8 * 3600000).toISOString().slice(0, 16) !== value.slice(0, 16)
  )
    invalid('交通票日期无效');
  return value;
}
export function transportTicketInput(body: Record<string, unknown>): TransportTicketInput {
  rejectUnknownFields(body, [
    'expectedRevision',
    'type',
    'role',
    'number',
    'departureStation',
    'arrivalStation',
    'departureAt',
    'arrivalAt',
    'bufferMinutes',
    'reminderEnabled',
    'reminderLeadMinutes',
    'reminderCompleted',
    'completed',
  ]);
  if (body.type !== 'train' && body.type !== 'flight') invalid('请选择火车或航班');
  if (body.role !== 'arrival' && body.role !== 'departure' && body.role !== 'transfer')
    invalid('请选择抵达、离开或途中接驳');
  const departureAt = timestamp(body.departureAt),
    arrivalAt = timestamp(body.arrivalAt);
  if (
    Date.parse(arrivalAt) <= Date.parse(departureAt) ||
    Date.parse(arrivalAt) - Date.parse(departureAt) > 7 * 86400000
  )
    invalid('到达须晚于出发，跨日车次请填写实际到达日期，最长支持7天');
  for (const key of ['reminderEnabled', 'reminderCompleted', 'completed'])
    if (typeof body[key] !== 'boolean') invalid(key + '必须为布尔值');
  return {
    expectedRevision: integer(body.expectedRevision, 2147483646, '版本'),
    type: body.type,
    role: body.role,
    number: requiredString(body.number, '车次/航班号', 1, 40),
    departureStation: requiredString(body.departureStation, '出发站/机场', 1, 120),
    arrivalStation: requiredString(body.arrivalStation, '到达站/机场', 1, 120),
    departureAt,
    arrivalAt,
    bufferMinutes: integer(body.bufferMinutes, 360, '进出站及接驳预留分钟'),
    reminderLeadMinutes: integer(body.reminderLeadMinutes, 1440, '提前提醒分钟'),
    reminderEnabled: body.reminderEnabled as boolean,
    reminderCompleted: body.reminderCompleted as boolean,
    completed: body.completed as boolean,
  };
}
