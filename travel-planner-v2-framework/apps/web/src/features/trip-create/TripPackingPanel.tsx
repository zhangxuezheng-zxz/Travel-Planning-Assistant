import { useEffect, useState, type FormEvent } from 'react';
import type { PackingSuggestions, Trip, TripPackingItem } from '@travel/shared';
import type { TripDraftApi } from './trip-draft-client';
import './trip-packing-panel.css';
import PackingReminderCard from './PackingReminderCard';
import type { PackingReminder } from '@travel/shared';

const groups = {
  basics: '出行常备',
  itinerary: '景点与活动',
  stay: '住宿准备',
  season: '月份与季节',
  weather: '短期天气',
} as const;
const labelKey = (label: string) => label.normalize('NFKC').replace(/\s+/g, '').toLowerCase();

export default function TripPackingPanel({ trip, api }: { trip: Trip; api: TripDraftApi }) {
  const [suggestions, setSuggestions] = useState<PackingSuggestions | null>(null);
  const [items, setItems] = useState<TripPackingItem[]>([]);
  const [reminder, setReminder] = useState<PackingReminder>({ enabled: false, remindAt: null });
  const [selected, setSelected] = useState(new Set<string>());
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [custom, setCustom] = useState('');
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    Promise.all([api.getPackingSuggestions(trip.id, controller.signal), api.getPacking(trip.id)])
      .then(([next, list]) => {
        if (active) {
          setSuggestions(next);
          setItems(list.items);
          setReminder(list.reminder);
          setSelected(
            (current) =>
              new Set([...current].filter((id) => next.items.some((item) => item.id === id))),
          );
        }
      })
      .catch(() => {
        if (active) setError('行李建议或清单读取失败，请重新读取；已保存的物品不会被清空。');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [api, trip.id, trip.revision, reload]);
  const added = (label: string) => items.some((item) => labelKey(item.label) === labelKey(label));
  const available = suggestions?.items.filter((item) => !added(item.label)) ?? [];
  const selectedIds = available.filter((item) => selected.has(item.id)).map((item) => item.id);
  async function change(action: () => ReturnType<TripDraftApi['getPacking']>, message: string) {
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      const value = await action();
      setItems(value.items);
      setReminder(value.reminder);
      window.dispatchEvent(new Event('travel-reminders-changed'));
      setFeedback(message);
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '保存失败，请重试。');
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function addSelected() {
    if (
      await change(
        () => api.addPacking(trip.id, { suggestionIds: selectedIds }),
        '已加入行李清单，装好后再勾选。',
      )
    )
      setSelected(new Set());
  }
  async function addCustom(event: FormEvent) {
    event.preventDefault();
    if (await change(() => api.addPacking(trip.id, { label: custom.trim() }), '物品已加入清单。'))
      setCustom('');
  }
  const completed = items.filter((item) => item.packed).length;
  return (
    <div className="trip-packing-panel">
      <PackingReminderCard
        trip={trip}
        api={api}
        items={items}
        settings={reminder}
        disabled={loading || busy}
        onSaved={(value) => {
          setItems(value.items);
          setReminder(value.reminder);
        }}
      />
      <div className="packing-heading">
        <div>
          <span className="packing-eyebrow">PACKING LIST</span>
          <h3>按这趟行程准备</h3>
          <p>先选需要的物品，再加入你的清单。</p>
        </div>
        <button
          type="button"
          className="packing-refresh"
          disabled={loading || busy}
          onClick={() => {
            setFeedback('');
            setReload((value) => value + 1);
          }}
        >
          更新建议
        </button>
      </div>
      {loading && (
        <p className="packing-loading" role="status">
          正在结合景点、活动、住宿和日期整理建议…
        </p>
      )}
      {error && (
        <div className="packing-error" role="alert">
          {error}
          <button type="button" onClick={() => setReload((value) => value + 1)} disabled={busy}>
            重新读取
          </button>
        </div>
      )}
      {suggestions && (
        <>
          <div className="packing-weather">
            <div className="packing-weather-head">
              <span className="packing-weather-icon" aria-hidden="true">
                ☼
              </span>
              <strong>
                {suggestions.weather.status === 'available' ? '出行日期天气' : '天气提示'}
              </strong>
            </div>
            <p>{suggestions.weather.message}</p>
            {suggestions.weather.days.length > 0 && (
              <ul className="packing-weather-days">
                {suggestions.weather.days.map((day) => (
                  <li key={day.date}>
                    <time dateTime={day.date}>{day.date.slice(5)}</time>
                    <span>
                      {day.dayWeather} / {day.nightWeather}
                    </span>
                    <b>
                      {day.low}–{day.high}℃
                    </b>
                  </li>
                ))}
              </ul>
            )}
            {suggestions.weather.source && (
              <small>来源：高德天气 · 预报发布时间 {suggestions.weather.reportTime}</small>
            )}
          </div>
          <div className="packing-select-actions">
            <button
              type="button"
              disabled={!available.length || busy || loading}
              onClick={() => setSelected(new Set(available.map((item) => item.id)))}
            >
              全选未加入项
            </button>
            <button
              type="button"
              disabled={!selectedIds.length || busy}
              onClick={() => setSelected(new Set())}
            >
              清除选择
            </button>
          </div>
          {Object.entries(groups).map(([group, title]) => {
            const values = suggestions.items.filter((item) => item.group === group);
            if (!values.length) return null;
            return (
              <section className="packing-suggestion-group" key={group}>
                <h4>
                  {title}
                  <span>{values.length}</span>
                </h4>
                {values.map((item) => (
                  <label
                    className={`packing-suggestion${added(item.label) ? ' is-added' : ''}`}
                    key={item.id}
                  >
                    <input
                      type="checkbox"
                      aria-label={`选择建议：${item.label}`}
                      checked={added(item.label) || selected.has(item.id)}
                      disabled={added(item.label) || busy || loading}
                      onChange={(event) =>
                        setSelected((current) => {
                          const next = new Set(current);
                          if (event.target.checked) next.add(item.id);
                          else next.delete(item.id);
                          return next;
                        })
                      }
                    />
                    <span>
                      <strong>{item.label}</strong>
                      {item.reasons.map((reason) => (
                        <small key={reason}>{reason}</small>
                      ))}
                    </span>
                    {added(item.label) && <em>已加入</em>}
                  </label>
                ))}
              </section>
            );
          })}
          <button
            type="button"
            className="workspace-primary packing-add-selected"
            disabled={!selectedIds.length || busy || loading}
            onClick={() => void addSelected()}
          >
            {busy ? '保存中…' : `加入清单${selectedIds.length ? `（${selectedIds.length}）` : ''}`}
          </button>
        </>
      )}
      <section className="packing-saved" aria-label="已加入的行李清单">
        <h3>
          我的行李{' '}
          <span>
            {completed} / {items.length} 已装好
          </span>
        </h3>
        {!!items.length && (
          <progress aria-label="行李打包进度" value={completed} max={items.length} />
        )}
        {!items.length && !loading && <p>清单还是空的。选取上方建议，或添加自己的物品。</p>}
        <ul>
          {items.map((item) => (
            <li key={item.id} className={item.packed ? 'is-packed' : ''}>
              <label>
                <input
                  type="checkbox"
                  aria-label={`已装好：${item.label}`}
                  checked={item.packed}
                  disabled={busy || loading}
                  onChange={(event) =>
                    void change(
                      () => api.updatePacking(trip.id, item.id, event.target.checked),
                      '打包状态已保存。',
                    )
                  }
                />
                <span>{item.label}</span>
              </label>
              <button
                type="button"
                aria-label={`移除${item.label}`}
                disabled={busy || loading}
                onClick={() =>
                  void change(() => api.removePacking(trip.id, item.id), '已从清单移除。')
                }
              >
                移除
              </button>
            </li>
          ))}
        </ul>
        <form className="trip-packing-add" onSubmit={(event) => void addCustom(event)}>
          <input
            aria-label="自定义行李物品"
            placeholder="还有什么要带的？"
            maxLength={60}
            value={custom}
            onChange={(event) => setCustom(event.target.value)}
            disabled={busy || loading}
          />
          <button type="submit" disabled={!custom.trim() || busy || loading}>
            添加物品
          </button>
        </form>
      </section>
      {feedback && (
        <p className="packing-feedback" role="status">
          {feedback}
        </p>
      )}
    </div>
  );
}
