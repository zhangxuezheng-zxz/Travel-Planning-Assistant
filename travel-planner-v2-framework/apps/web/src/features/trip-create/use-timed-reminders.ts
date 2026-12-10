import { useEffect } from 'react';
import type { TripList, TripStateDocument, TransportTicket } from '@travel/shared';
import { ticketReminders } from '@travel/shared/trip-logistics';
import type { ApiClient } from '../../lib/api-client';
import { buildPackingReminder, packingAttention } from './packing-reminder';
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
  onPackingPending?: (pending: boolean) => void,
) {
  useEffect(() => {
    let active = true,
      busy = false,
      loaded = 0;
    let generation = 0;
    let schedule: TripReminder[] = [];
    const key = `travel:timed-reminders:${userId}`;
    async function check() {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const version = generation;
        const now = Date.now();
        if (now - loaded > 300000) {
          const upcoming: TripReminder[] = [];
          let packingPending = false;
          for (let page = 1; ; page++) {
            const result = await client.request<TripList>(`/trips?page=${page}&pageSize=100`);
            if (!active) return;
            for (const trip of result.items) {
              if (packingAttention(trip, new Date(now)) > 0) packingPending = true;
              const { startDate, endDate, transportMode, themes } = trip.planningInput;
              if (trip.status !== 'planned' || !startDate || !endDate) continue;
              const state = await client.request<TripStateDocument>(`/trips/${trip.id}/state`);
              if (!active) return;
              const tickets = await client.request<{ items: TransportTicket[] }>(
                `/trips/${trip.id}/transport-tickets`,
              );
              if (!active) return;
              upcoming.push(...ticketReminders(trip.id, tickets.items));
              const settings = readReminderSettings(state.reminders, transportMode);
              const packing = buildPackingReminder(
                trip.id,
                trip.title,
                state.packing,
                state.packingReminder,
              );
              if (packing) upcoming.push(packing);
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
                ).filter(
                  (r) =>
                    (r.kind !== 'packing' ||
                      (!state.packingReminder?.remindAt &&
                        state.packing.some((item) => !item.packed))) &&
                    localStorage.getItem(key) === 'on' &&
                    startDate <= shiftDate(shanghaiDate(), 181) &&
                    endDate >= shanghaiDate() &&
                    !settings.completed.includes(r.id),
                ),
              );
            }
            if (page * result.pageSize >= result.total || !result.items.length) break;
          }
          schedule = upcoming;
          loaded = version === generation ? now : 0;
          if (active && version === generation) onPackingPending?.(packingPending);
        }
        if (!active || version !== generation) return;
        const seenKey = `${key}:seen`;
        const seen: Record<string, number> = JSON.parse(localStorage.getItem(seenKey) || '{}');
        const due = schedule.filter((r) => {
          const age = now - Date.parse(r.due);
          return age >= 0 && age < (r.kind === 'packing' ? 86400000 : 3600000) && !seen[r.id];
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
      generation++;
      loaded = 0;
      void check();
    }
    void check();
    const timer = setInterval(() => void check(), 30000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('travel-reminders-changed', refresh);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('travel-reminders-changed', refresh);
    };
  }, [client, userId, notify, onPackingPending]);
}
