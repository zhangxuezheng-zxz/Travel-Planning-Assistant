import { useEffect, useState, type FormEvent } from 'react';
import type { PackingList, PackingReminder, Trip, TripPackingItem } from '@travel/shared';
import type { TripDraftApi } from './trip-draft-client';
import { buildPackingReminder, shanghaiReminderInput } from './packing-reminder';
import { calendarFile } from './trip-reminders';
export default function PackingReminderCard({
  trip,
  api,
  items,
  settings,
  onSaved,
  disabled,
}: {
  trip: Trip;
  api: TripDraftApi;
  items: TripPackingItem[];
  settings: PackingReminder;
  onSaved: (value: PackingList) => void;
  disabled: boolean;
}) {
  const [enabled, setEnabled] = useState(settings.enabled);
  const defaultTime = trip.planningInput.startDate
    ? `${trip.planningInput.startDate}T20:00:00+08:00`
    : new Date(Date.now() + 3600000).toISOString();
  const [time, setTime] = useState(
    shanghaiReminderInput(
      settings.remindAt ?? new Date(Date.parse(defaultTime) - 86400000).toISOString(),
    ),
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    setEnabled(settings.enabled);
    if (settings.remindAt) setTime(shanghaiReminderInput(settings.remindAt));
  }, [settings.enabled, settings.remindAt]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  const pending = items.filter((item) => !item.packed);
  const due =
    settings.enabled &&
    settings.remindAt &&
    Date.parse(settings.remindAt) <= now &&
    pending.length > 0;
  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const remindAt = time ? new Date(time + ':00+08:00').toISOString() : null;
      const value = await api.savePackingReminder(trip.id, { enabled, remindAt });
      onSaved(value);
      window.dispatchEvent(new Event('travel-reminders-changed'));
      setMessage(enabled ? '打包提醒已保存。' : '打包提醒已关闭。');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '提醒保存失败，请重试。');
    } finally {
      setBusy(false);
    }
  }
  function exportReminder() {
    const reminder = buildPackingReminder(trip.id, trip.title, items, settings);
    if (!reminder) return;
    const url = URL.createObjectURL(
      new Blob([calendarFile([reminder])], { type: 'text/calendar;charset=utf-8' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = '行李打包提醒.ics';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage('日历文件已导出，请导入系统日历并确认提醒设置。');
  }
  return (
    <details className="packing-reminder" aria-label="行李打包提醒">
      <summary className="packing-reminder-summary">
        <span className="packing-reminder-summary-text">
          <strong>打包提醒</strong>
          <small>
            {settings.enabled
              ? settings.remindAt
                ? `已设为 ${shanghaiReminderInput(settings.remindAt).replace('T', ' ')}（北京时间）`
                : '尚未设置时间'
              : '尚未开启提醒'}
          </small>
        </span>
        <span className="packing-reminder-chip" data-enabled={settings.enabled}>
          {due ? '时间已到' : settings.enabled ? '已开启' : '未开启'}
        </span>
      </summary>
      <div className="packing-reminder-body">
        {due && (
          <div role="alert" className="packing-error">
            提醒时间已到，还有 {pending.length} 件未装好：
            {pending.map((item) => item.label).join('、')}。
          </div>
        )}
        {settings.enabled && items.length > 0 && pending.length === 0 && (
          <p className="packing-reminder-complete" role="status">
            行李已全部装好，本次不再提示未完成物品。
          </p>
        )}
        <form onSubmit={(event) => void save(event)}>
          <label className="packing-reminder-toggle">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(event) => setEnabled(event.target.checked)}
              disabled={busy || disabled}
            />
            开启行李打包提醒
          </label>
          {enabled && (
            <label className="packing-reminder-time">
              提醒时间（北京时间）
              <input
                type="datetime-local"
                aria-label="行李提醒时间"
                value={time}
                onChange={(event) => setTime(event.target.value)}
                required
                disabled={busy || disabled}
              />
            </label>
          )}
          <div className="packing-select-actions">
            <button type="submit" disabled={busy || disabled}>
              {busy ? '保存中…' : '保存提醒'}
            </button>
            <button
              type="button"
              disabled={busy || disabled}
              onClick={() => {
                setEnabled(true);
                setTime(shanghaiReminderInput(new Date(Date.now() + 90000).toISOString()));
                setMessage('已选稍后提醒，点击“保存提醒”生效。');
              }}
            >
              稍后提醒我
            </button>
            <button
              type="button"
              disabled={
                !settings.enabled ||
                !pending.length ||
                !settings.remindAt ||
                Date.parse(settings.remindAt) <= now
              }
              onClick={exportReminder}
            >
              导出日历提醒
            </button>
          </div>
        </form>
        <small className="packing-reminder-note">
          到时会在页面前台提示未装好的物品。关闭网页不会后台推送；需要系统提醒请导出并导入日历。清单为空或全部装好时不提示。
        </small>
        {message && (
          <p className="packing-reminder-feedback" role="status">
            {message}
          </p>
        )}
      </div>
    </details>
  );
}
