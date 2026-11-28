import { useEffect } from 'react';
import type { TripList, TripStateDocument } from '@travel/shared';
import type { ApiClient } from '../../lib/api-client';
import {
  buildReminders,
  readReminderSettings,
  shanghaiDate,
  shiftDate,
  type TripReminder,
} from './trip-reminders';
export function useTimedReminders(
  client: ApiClient,
  userId: string,
  notify: (message: string) => void,
) {
  useEffect(() => {
    let active = true,
      busy = false,
      loaded = 0;
    let schedule: TripReminder[] = [];
    const key = `travel:timed-reminders:${userId}`;
    async function check() {
      if (busy || document.hidden || localStorage.getItem(key) !== 'on') return;
      busy = true;
      try {
        const now = Date.now();
        if (now - loaded > 300000) {
          const upcoming: TripReminder[] = [];
          for (let page = 1; ; page++) {
            const result = await client.request<TripList>(`/trips?page=${page}&pageSize=100`);
            if (!active) return;
            for (const trip of result.items) {
              const { startDate, endDate, transportMode, themes } = trip.planningInput;
              if (
                trip.status !== 'planned' ||
                !startDate ||
                !endDate ||
                endDate < shanghaiDate() ||
                startDate > shiftDate(shanghaiDate(), 181)
              )
                continue;
              const state = await client.request<TripStateDocument>(`/trips/${trip.id}/state`);
              if (!active) return;
              const settings = readReminderSettings(state.reminders, transportMode);
              upcoming.push(
                ...buildReminders(
                  {
                    id: trip.id,
                    destination: trip.title,
                    startDate,
                    endDate,
                    transport: transportMode,
                    themes,
                  },
                  settings,
                ).filter((r) => !settings.completed.includes(r.id)),
              );
            }
            if (page * result.pageSize >= result.total || !result.items.length) break;
          }
          schedule = upcoming;
          loaded = now;
        }
        if (!active || localStorage.getItem(key) !== 'on') return;
        const seenKey = `${key}:seen`;
        const seen: Record<string, number> = JSON.parse(localStorage.getItem(seenKey) || '{}');
        const due = schedule.filter((r) => {
          const age = now - Date.parse(r.due);
          return age >= 0 && age < 3600000 && !seen[r.id];
        });
        if (due.length) {
          for (const r of due) seen[r.id] = now;
          localStorage.setItem(
            seenKey,
            JSON.stringify(
              Object.fromEntries(Object.entries(seen).filter(([, v]) => now - v < 86400000)),
            ),
          );
          notify(due.map((r) => `${r.title} · ${r.detail}`).join('；'));
        }
      } catch {
        /* Retry on the next foreground check. */
      } finally {
        busy = false;
      }
    }
    function refresh() {
      loaded = 0;
      void check();
    }
    void check();
    const timer = setInterval(() => void check(), 30000);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('travel-reminders-changed', refresh);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('travel-reminders-changed', refresh);
    };
  }, [client, userId, notify]);
}
