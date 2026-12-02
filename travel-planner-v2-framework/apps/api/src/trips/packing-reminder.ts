import type { PackingReminder } from '@travel/shared' with { 'resolution-mode': 'import' };
import { ApiError } from '../common/api-error';
export function readPackingReminder(raw: unknown): PackingReminder {
  if (!raw || typeof raw !== 'object') return { enabled: false, remindAt: null };
  const value = raw as Record<string, unknown>;
  const stamp =
    typeof value.remindAt === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(
      value.remindAt,
    ) &&
    Number.isFinite(Date.parse(value.remindAt.slice(0, 10) + 'T00:00:00Z')) &&
    new Date(value.remindAt.slice(0, 10) + 'T00:00:00Z').toISOString().slice(0, 10) ===
      value.remindAt.slice(0, 10)
      ? Date.parse(value.remindAt)
      : NaN;
  return Number.isFinite(stamp)
    ? { enabled: value.enabled === true, remindAt: new Date(stamp).toISOString() }
    : { enabled: false, remindAt: null };
}
export function packingReminderInput(raw: Record<string, unknown>): PackingReminder {
  if (
    Object.keys(raw).some((key) => !['enabled', 'remindAt'].includes(key)) ||
    typeof raw.enabled !== 'boolean'
  )
    throw new ApiError('VALIDATION_ERROR', '打包提醒参数不正确', 400);
  const result = readPackingReminder(raw);
  if (raw.remindAt !== null && !result.remindAt)
    throw new ApiError('VALIDATION_ERROR', '提醒时间必须包含时区且为有效时间', 400);
  if (raw.enabled && (!result.remindAt || Date.parse(result.remindAt) <= Date.now()))
    throw new ApiError('VALIDATION_ERROR', '请选择未来的打包提醒时间', 400);
  return result;
}
