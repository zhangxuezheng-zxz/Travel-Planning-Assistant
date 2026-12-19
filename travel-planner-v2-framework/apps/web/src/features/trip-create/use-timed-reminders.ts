import { useEffect } from 'react';
import type { ApiClient } from '../../lib/api-client';
import type { TripReminder } from './trip-reminders';

export type Switches = {
  save: boolean;
  timed: boolean;
  email: boolean;
  media: boolean | null;
  location: boolean;
};
export type Settings = Switches & {
  configured: boolean;
  emailReady: boolean;
  emailConfigured: boolean;
};
export type ReminderFeed = {
  settings: Settings;
  packing: Record<string, number>;
  due: TripReminder[];
};

export function useTimedReminders(
  client: ApiClient,
  userId: string,
  notify: (message: string) => void,
  receive: (feed: ReminderFeed | null) => void,
) {
  useEffect(() => {
    let active = true,
      busy = false,
      refreshNeeded = false;
    const key = `travel:timed-reminders:${userId}`;
    const seenKey = key + ':seen';
    let seen: Record<string, number> = {};
    try {
      seen = JSON.parse(localStorage.getItem(seenKey) || '{}') ?? {};
    } catch {
      /* 缓存不可用时只在本次会话去重 */
    }
    async function check() {
      if (document.hidden || !active) return;
      if (busy) {
        refreshNeeded = true;
        return;
      }
      busy = true;
      try {
        const feed = await client.request<ReminderFeed>('/users/me/reminders');
        if (!active || refreshNeeded) return;
        if (!feed.settings.configured) {
          const legacy: Partial<Switches> = {};
          try {
            const timed = localStorage.getItem(key);
            const saved = localStorage.getItem(`travel:save-notifications:${userId}`);
            if (timed !== null) legacy.timed = timed === 'on';
            if (saved !== null) legacy.save = saved === 'on';
          } catch {
            /* 只迁移账号专属的提醒设置，不沿用共享设备上的隐私授权 */
          }
          if (Object.keys(legacy).length)
            feed.settings = await client.request<Settings>('/users/me/settings', {
              method: 'PATCH',
              body: legacy,
            });
        }
        if (!active || refreshNeeded) return;
        if (!feed.settings.timed) feed.due = [];
        receive(feed);
        if (document.hidden) return;
        const now = Date.now();
        const fresh = feed.due.filter((r) => !seen[r.id]);
        if (!fresh.length) return;
        for (const r of fresh) seen[r.id] = now;
        seen = Object.fromEntries(Object.entries(seen).filter(([, v]) => now - v < 86400000));
        try {
          localStorage.setItem(seenKey, JSON.stringify(seen));
        } catch {
          /* 内存仍可去重 */
        }
        const first = fresh[0];
        const summary = first.title + ' · ' + first.detail;
        notify(
          fresh.length > 1
            ? `有 ${fresh.length} 条出行提醒，请在「行程」查看`
            : Array.from(summary).length <= 60
              ? summary
              : `${Array.from(first.title).slice(0, 32).join('')} · 请在「行程」查看详情`,
        );
      } catch {
        if (active && !refreshNeeded) receive(null);
      } finally {
        busy = false;
        if (refreshNeeded) {
          refreshNeeded = false;
          void check();
        }
      }
    }
    void check();
    const timer = setInterval(check, 30000);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('travel-reminders-changed', check);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('travel-reminders-changed', check);
    };
  }, [client, userId, notify, receive]);
}
