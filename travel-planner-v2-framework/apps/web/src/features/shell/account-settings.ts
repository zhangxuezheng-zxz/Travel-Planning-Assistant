import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ApiClient } from '../../lib/api-client';
import { locateDevice } from '../../lib/device-preferences';
import {
  useTimedReminders,
  type ReminderFeed,
  type Settings,
  type Switches,
} from '../trip-create/use-timed-reminders';

export function refreshReminders() {
  window.dispatchEvent(new Event('travel-reminders-changed'));
}

export function useAccountSettings(
  client: ApiClient,
  userId: string,
  notify: (message: string) => void,
) {
  const [feed, setFeed] = useState<ReminderFeed | null>(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState<Partial<Switches> | null>(null);
  const saving = pending !== null;
  const busy = useRef(false);
  const [denied, setDenied] = useState(false);
  useEffect(() => {
    let active = true;
    let permission: PermissionStatus | undefined;
    function check() {
      if (active) setDenied(permission?.state === 'denied');
    }
    void navigator.permissions
      ?.query({ name: 'geolocation' })
      .then((result) => {
        if (!active) return;
        permission = result;
        check();
        result.addEventListener('change', check);
      })
      .catch(() => {
        /* 不支持查询时，由浏览器在定位时决定 */
      });
    return () => {
      active = false;
      permission?.removeEventListener('change', check);
    };
  }, []);
  const receive = useCallback((next: ReminderFeed | null) => {
    if (busy.current) return;
    setFeed(next);
    setError(next ? '' : '暂时无法加载设置，已暂停自动定位和文件选择。');
  }, []);
  useTimedReminders(client, userId, notify, receive);
  const settings = feed?.settings;
  async function change(kind: keyof Switches, allowed: boolean) {
    if (busy.current || !settings) return;
    busy.current = true;
    setPending({ [kind]: allowed });
    setError('');
    try {
      if (kind === 'location' && allowed) {
        await new Promise<GeolocationPosition>((resolve, reject) =>
          locateDevice(resolve, reject, { timeout: 10000 }),
        );
        setDenied(false);
      }
      const updated = await client.request<Settings>('/users/me/settings', {
        method: 'PATCH',
        body: { [kind]: allowed },
      });
      setFeed((old) => old && { ...old, settings: updated, due: updated.timed ? old.due : [] });
      if (kind === 'timed' && !updated.timed) notify('');
      refreshReminders();
    } catch (e) {
      const msg =
        kind === 'location' && allowed && !(e instanceof Error)
          ? '无法定位，请检查浏览器的位置权限。'
          : '设置保存失败，请重试。';
      setError(msg);
      notify(msg);
    } finally {
      busy.current = false;
      setPending(null);
    }
  }
  function allowMedia() {
    if (!settings || saving) {
      window.alert('请等设置加载完成后再选择文件。');
      return false;
    }
    if (settings.media === false) {
      window.alert('请先在「我的 → 授权与隐私」开启照片与视频。');
      return false;
    }
    if (settings.media === true) return true;
    const ok = window.confirm(
      '允许随心行上传你手动选择的照片和视频吗？可在「我的 → 授权与隐私」中关闭。',
    );
    void change('media', ok);
    return ok;
  }
  return {
    settings,
    pending,
    error,
    saving,
    denied,
    autoLocate: !!settings?.location && !denied,
    locationBlocked: !!settings?.location && denied,
    emailBlocked: !!settings?.timed && !!settings.email && !settings.emailReady,
    change,
    allowMedia,
    feed,
  };
}
export const AccountContext = createContext<ReturnType<typeof useAccountSettings> | null>(null);
export function useAccount() {
  return useContext(AccountContext);
}
export function useTripAlerts(id: string) {
  const feed = useAccount()?.feed;
  const packing = feed?.packing[id] ?? 0;
  const due = feed?.due.filter((r) => r.tripId === id) ?? [];
  const departure = due.length > 0;
  return { packing, departure, due, pending: packing > 0 || departure, loaded: !!feed };
}
