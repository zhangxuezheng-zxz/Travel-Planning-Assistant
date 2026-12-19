import { useTripAlerts } from '../shell/account-settings';
import { useEffect, useMemo, useState, useRef } from 'react';
import type { ReminderSettings, TransportMode, TripStateDocument } from '@travel/shared';
import {
  buildReminders,
  downloadReminders,
  defaultReminderSettings,
  deleteLegacyReminderSettings,
  readLegacyReminderSettings,
  readReminderSettings,
  type ReminderTrip,
} from './trip-reminders';
import './trip-preparation.css';

function reminderDate(date: string) {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(date));
}

export interface TripPreparationProps {
  tripId: string;
  destination: string;
  startDate: string;
  endDate: string;
  transport: TransportMode;
  getState?: () => Promise<TripStateDocument>;
  saveState?: (patch: Partial<TripStateDocument>) => Promise<TripStateDocument>;
  /** 旧 localStorage key 是否只对应当前这一条行程；无法确认时返回 false。 */
  isUniqueLegacyOwner?: (destination: string, startDate: string) => Promise<boolean>;
}

export default function TripPreparation({
  tripId,
  destination,
  startDate,
  endDate,
  transport,
  getState,
  saveState,
  isUniqueLegacyOwner,
}: TripPreparationProps) {
  const alerts = useTripAlerts(tripId);
  const trip: ReminderTrip = useMemo(
    () => ({ id: tripId, destination, startDate, endDate }),
    [tripId, destination, startDate, endDate],
  );
  const [settings, setSettings] = useState<ReminderSettings>(() =>
    defaultReminderSettings(transport),
  );
  const [loading, setLoading] = useState(!!getState);
  const queue = useRef(Promise.resolve());
  const latest = useRef(0);
  const confirmed = useRef<ReminderSettings | null>(null);
  const [message, setMessage] = useState('');
  const reminders = useMemo(() => buildReminders(trip, settings), [trip, settings]);

  // 读取服务端提醒；服务端为空时尝试一次性迁移旧 localStorage 数据。
  // 未提供 getState 时（例如向导预览）仅本地展示，不做持久化。
  useEffect(() => {
    if (!getState) return;
    let active = true;
    setLoading(true);
    getState()
      .then(async (state) => {
        if (!active) return;
        const server = readReminderSettings(state.reminders, transport);
        // 服务端已有提醒时以服务端为准，不覆盖。
        if (state.reminders) {
          setSettings(server);
          return;
        }
        const legacy = readLegacyReminderSettings(destination, startDate, transport);
        if (!legacy) {
          setSettings(server);
          return;
        }
        // 旧 key 可能对应多条同目的地、同出发日期的行程；存在歧义时不自动迁移。
        if (isUniqueLegacyOwner && !(await isUniqueLegacyOwner(destination, startDate))) {
          setSettings(server);
          return;
        }
        if (!saveState) {
          if (active) setSettings(legacy);
          return;
        }
        try {
          await saveState({ reminders: legacy });
          deleteLegacyReminderSettings(destination, startDate);
          window.dispatchEvent(new Event('travel-reminders-changed'));
          if (active) setSettings(legacy);
        } catch (error) {
          console.warn('出行提醒迁移失败，已保留旧数据', error);
          if (active) setSettings(legacy);
        }
      })
      .catch((error) => {
        console.warn('读取出行提醒失败，回退旧数据', error);
        const legacy = readLegacyReminderSettings(destination, startDate, transport);
        if (active) {
          setSettings(legacy ?? defaultReminderSettings(transport));
          setMessage('未能读取最新提醒设置，请重新打开出发工具。');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [destination, getState, isUniqueLegacyOwner, saveState, startDate, transport]);

  function update(next: ReminderSettings) {
    setSettings(next);
    setMessage('');
    if (!saveState) return;
    // 输入时间或天数时保留焦点，按编辑顺序写入，避免旧响应覆盖新值。
    const version = ++latest.current;
    confirmed.current ??= settings;
    queue.current = queue.current.then(async () => {
      try {
        await saveState({ reminders: next });
        confirmed.current = next;
        window.dispatchEvent(new Event('travel-reminders-changed'));
      } catch {
        if (version === latest.current) {
          setSettings(confirmed.current ?? settings);
          setMessage('提醒保存失败，请检查网络后重试。');
        }
      }
    });
  }

  function exportCalendar() {
    const remaining = reminders.filter(
      (reminder) =>
        !settings.completed.includes(reminder.id) && new Date(reminder.due) > new Date(),
    );
    if (!remaining.length) {
      setMessage('没有未来的待办提醒可导出，请检查日期或提醒设置。');
      return;
    }
    downloadReminders(remaining, `${destination}-出行提醒.ics`);
    setMessage('');
  }

  const train = settings.enabled && settings.train;
  const flight = settings.enabled && settings.flight;
  function toggle(nextTrain: boolean, nextFlight: boolean) {
    update({ ...settings, enabled: nextTrain || nextFlight, train: nextTrain, flight: nextFlight });
  }
  return (
    <section className="trip-preparation" aria-label="购票与值机提醒">
      <h3>
        购票与值机提醒
        {alerts.due.some((r) => reminders.some((item) => item.id === r.id)) && (
          <i className="trip-alert-dot" aria-hidden="true" />
        )}
      </h3>
      <label className="prep-check">
        铁路购票提醒
        <input
          disabled={loading}
          type="checkbox"
          checked={train}
          onChange={(e) => toggle(e.target.checked, flight)}
        />
      </label>
      <label className="prep-check">
        航班购票与值机提醒
        <input
          disabled={loading}
          type="checkbox"
          checked={flight}
          onChange={(e) => toggle(train, e.target.checked)}
        />
      </label>
      {(train || flight) && (
        <div className="prep-block">
          <label className="prep-field">
            购票提醒时间
            <input
              disabled={loading}
              type="time"
              value={settings.saleTime}
              onChange={(e) => {
                if (e.target.value) update({ ...settings, saleTime: e.target.value });
              }}
            />
          </label>
          {flight && (
            <>
              <label className="prep-field">
                机票提前天数
                <input
                  disabled={loading}
                  type="number"
                  min={1}
                  max={180}
                  value={settings.flightTicketLeadDays}
                  onChange={(e) => {
                    const days = Number(e.target.value);
                    if (Number.isInteger(days) && days >= 1 && days <= 180)
                      update({ ...settings, flightTicketLeadDays: days });
                  }}
                />
              </label>
              <label className="prep-field">
                计划起飞时间
                <input
                  disabled={loading}
                  type="time"
                  value={settings.departureTime}
                  onChange={(e) => {
                    if (e.target.value) update({ ...settings, departureTime: e.target.value });
                  }}
                />
              </label>
              <label className="prep-field">
                提前提醒值机
                <select
                  disabled={loading}
                  value={settings.checkInLeadMinutes}
                  onChange={(e) =>
                    update({ ...settings, checkInLeadMinutes: Number(e.target.value) })
                  }
                >
                  {[60, 90, 120, 180, 240].map((minutes) => (
                    <option key={minutes} value={minutes}>
                      {minutes} 分钟
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          {train && <p className="prep-caption">铁路起售时间为估算，以 12306 为准。</p>}
          {flight && <p className="prep-caption">值机与登机时间以航空公司通知为准。</p>}
          {reminders.length > 0 && (
            <>
              <ul className="prep-list">
                {reminders.map((reminder) => (
                  <li
                    key={reminder.id}
                    className={settings.completed.includes(reminder.id) ? 'done' : ''}
                  >
                    <label>
                      <input
                        disabled={loading}
                        type="checkbox"
                        aria-description={
                          alerts.due.some((r) => r.id === reminder.id)
                            ? '提醒时间已到，勾选后标为完成'
                            : undefined
                        }
                        checked={settings.completed.includes(reminder.id)}
                        onChange={() =>
                          update({
                            ...settings,
                            completed: settings.completed.includes(reminder.id)
                              ? settings.completed.filter((id) => id !== reminder.id)
                              : [...settings.completed, reminder.id],
                          })
                        }
                      />
                      <span>
                        <strong>
                          {reminder.title}
                          {alerts.due.some((r) => r.id === reminder.id) && (
                            <i className="trip-alert-dot" aria-hidden="true" />
                          )}
                        </strong>
                        <small>{reminderDate(reminder.due)}</small>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>

              <button type="button" className="prep-export" onClick={exportCalendar}>
                导出日历提醒
              </button>
            </>
          )}
        </div>
      )}

      {message && (
        <p className="prep-message" role="status">
          {message}
        </p>
      )}
    </section>
  );
}
