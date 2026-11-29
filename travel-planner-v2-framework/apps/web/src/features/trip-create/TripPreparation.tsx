import { useEffect, useMemo, useState } from 'react';
import type { ReminderSettings, TransportMode, TripStateDocument } from '@travel/shared';
import {
  buildReminders,
  calendarFile,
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
  themes: string[];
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
  themes,
  transport,
  getState,
  saveState,
  isUniqueLegacyOwner,
}: TripPreparationProps) {
  const trip: ReminderTrip = useMemo(
    () => ({ id: tripId, destination, startDate, endDate, themes, transport }),
    [tripId, destination, startDate, endDate, themes, transport],
  );
  const [settings, setSettings] = useState<ReminderSettings>(() =>
    defaultReminderSettings(transport),
  );
  const [message, setMessage] = useState('');
  const reminders = useMemo(() => buildReminders(trip, settings), [trip, settings]);

  // 读取服务端提醒；服务端为空时尝试一次性迁移旧 localStorage 数据。
  // 未提供 getState 时（例如向导预览）仅本地展示，不做持久化。
  useEffect(() => {
    if (!getState) return;
    let active = true;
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
          if (active) setSettings(legacy);
        } catch (error) {
          console.warn('出行提醒迁移失败，已保留旧数据', error);
          if (active) setSettings(legacy);
        }
      })
      .catch((error) => {
        console.warn('读取出行提醒失败，回退旧数据', error);
        const legacy = readLegacyReminderSettings(destination, startDate, transport);
        if (active) setSettings(legacy ?? defaultReminderSettings(transport));
      });
    return () => {
      active = false;
    };
  }, [destination, getState, isUniqueLegacyOwner, saveState, startDate, transport]);

  function update(next: ReminderSettings) {
    setSettings(next);
    setMessage('');
    if (!saveState) return;
    void saveState({ reminders: next })
      .then(() => window.dispatchEvent(new Event('travel-reminders-changed')))
      .catch(() => {
        setMessage('提醒保存失败，请检查网络后重试。');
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
    const url = URL.createObjectURL(
      new Blob([calendarFile(remaining)], { type: 'text/calendar;charset=utf-8' }),
    );
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${destination}-出行提醒.ics`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage('');
  }

  return (
    <section className="trip-preparation" aria-label="出发提醒设置">
      <label className="prep-check">
        <span>启用本次出发提醒</span>
        <input
          type="checkbox"
          checked={settings.enabled}
          onChange={(event) => update({ ...settings, enabled: event.target.checked })}
        />
      </label>

      {settings.enabled && (
        <div className="prep-block">
          <label className="prep-check">
            <input
              type="checkbox"
              checked={settings.train}
              onChange={(event) => update({ ...settings, train: event.target.checked })}
            />
            铁路购票提醒
          </label>
          {settings.train && (
            <label className="prep-field">
              火车票开售提醒时间
              <input
                type="time"
                value={settings.saleTime}
                onChange={(event) => {
                  if (event.target.value) update({ ...settings, saleTime: event.target.value });
                }}
              />
            </label>
          )}

          <label className="prep-check">
            <input
              type="checkbox"
              checked={settings.flight}
              onChange={(event) => update({ ...settings, flight: event.target.checked })}
            />
            航班购票与值机提醒
          </label>
          {settings.flight && (
            <div className="prep-row">
              <label className="prep-field">
                机票购买提醒提前天数
                <input
                  type="number"
                  min={1}
                  max={180}
                  value={settings.flightTicketLeadDays}
                  onChange={(event) => {
                    const days = Number(event.target.value);
                    if (Number.isInteger(days) && days >= 1 && days <= 180)
                      update({ ...settings, flightTicketLeadDays: days });
                  }}
                />
              </label>
              <label className="prep-field">
                值机与登机核对提醒提前
                <select
                  value={settings.checkInLeadMinutes}
                  onChange={(event) =>
                    update({ ...settings, checkInLeadMinutes: Number(event.target.value) })
                  }
                >
                  {[60, 90, 120, 180, 240].map((minutes) => (
                    <option key={minutes} value={minutes}>
                      {minutes} 分钟
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          <div className="prep-row">
            <label className="prep-field">
              计划出发时间
              <input
                type="time"
                value={settings.departureTime}
                onChange={(event) => {
                  if (event.target.value)
                    update({ ...settings, departureTime: event.target.value });
                }}
              />
            </label>
            <label className="prep-field">
              出发提醒提前
              <select
                value={settings.departureLeadHours}
                onChange={(event) =>
                  update({ ...settings, departureLeadHours: Number(event.target.value) })
                }
              >
                {[1, 2, 3, 4].map((hours) => (
                  <option key={hours} value={hours}>
                    {hours} 小时
                  </option>
                ))}
              </select>
            </label>
          </div>

          <p className="trip-tool-note">
            铁路按通常 15 天预售期估算。航班值机、托运与登机截止时间以承运航空公司通知为准。
          </p>
          <ul className="prep-list">
            {reminders.map((reminder) => (
              <li
                key={reminder.id}
                className={settings.completed.includes(reminder.id) ? 'done' : ''}
              >
                <label>
                  <input
                    type="checkbox"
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
                    <strong>{reminder.title}</strong>
                    <small>{reminderDate(reminder.due)}</small>
                    <small>{reminder.detail}</small>
                  </span>
                </label>
              </li>
            ))}
          </ul>

          <button type="button" className="prep-export" onClick={exportCalendar}>
            导出日历提醒 .ics
          </button>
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
