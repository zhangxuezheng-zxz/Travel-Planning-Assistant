import { useTripAlerts } from '../shell/account-settings';
import { useEffect, useState, type FormEvent } from 'react';
import type { PackingList, PackingSuggestions, Trip } from '@travel/shared';
import type { TripDraftApi } from './trip-draft-client';
import './trip-packing-panel.css';

const groups = {
  basics: '出行常备',
  weather: '天气与季节',
  itinerary: '行程与住宿',
} as const;
const labelKey = (label: string) => label.normalize('NFKC').replace(/\s+/g, '').toLowerCase();

export default function TripPackingPanel({ trip, api }: { trip: Trip; api: TripDraftApi }) {
  const alerts = useTripAlerts(trip.id);
  const [suggestions, setSuggestions] = useState<PackingSuggestions | null>(null);
  const [list, setList] = useState<PackingList | null>(null);
  const [selected, setSelected] = useState(new Set<string>());
  const [reload, setReload] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [forecastError, setForecastError] = useState(false);
  const [refreshing, setRefreshing] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [custom, setCustom] = useState('');

  // 天气请求可能较慢；清单可先显示，刷新建议也不覆盖已勾选的物品。
  useEffect(() => {
    let active = true;
    setError('');
    setList(null);
    api
      .getPacking(trip.id)
      .then((value) => {
        if (active) setList(value);
      })
      .catch(() => {
        if (active) setError('行李清单读取失败。');
      });
    return () => {
      active = false;
    };
  }, [api, trip.id, reload]);

  useEffect(() => {
    const controller = new AbortController();
    setRefreshing(true);
    setForecastError(false);
    api
      .getPackingSuggestions(trip.id, controller.signal)
      .then((next) => {
        if (controller.signal.aborted) return;
        setSuggestions(next);
        setSelected(
          (current) =>
            new Set([...current].filter((id) => next.items.some((item) => item.id === id))),
        );
      })
      .catch(() => {
        if (!controller.signal.aborted) setForecastError(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setRefreshing(false);
      });
    return () => controller.abort();
  }, [api, trip.id, trip.revision, refresh]);

  const items = list?.items ?? [];
  const completed = items.filter((item) => item.packed).length;
  const added = new Set(items.map((item) => labelKey(item.label)));
  const available = suggestions?.items.filter((item) => !added.has(labelKey(item.label))) ?? [];
  const selectedIds = available.filter((item) => selected.has(item.id)).map((item) => item.id);
  const weather = suggestions?.weather;
  const locked = busy || !list;
  async function change(action: () => Promise<PackingList>, message: string) {
    if (locked) return false;
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      const value = await action();
      setList(value);
      setSelected(
        (current) =>
          new Set(
            [...current].filter((id) => {
              const candidate = suggestions?.items.find((item) => item.id === id);
              return (
                candidate &&
                !value.items.some((item) => labelKey(item.label) === labelKey(candidate.label))
              );
            }),
          ),
      );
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
  async function togglePacked(id: string, packed: boolean) {
    if (!list || busy) return;
    const previous = list;
    setList({ ...list, items: items.map((item) => (item.id === id ? { ...item, packed } : item)) });
    if (!(await change(() => api.updatePacking(trip.id, id, packed), '已更新打包进度')))
      setList(previous);
  }
  async function addCustom(event: FormEvent) {
    event.preventDefault();
    const label = custom.trim();
    if (label && (await change(() => api.addPacking(trip.id, { label }), '已添加物品')))
      setCustom('');
  }
  return (
    <div className="trip-packing-panel">
      <section className="packing-weather" aria-label="出行天气">
        <div className="packing-heading">
          <h3>出行天气</h3>
          <button
            type="button"
            disabled={refreshing || busy}
            aria-label="刷新天气和行李推荐"
            onClick={() => setRefresh((n) => n + 1)}
          >
            {refreshing ? '更新中…' : '刷新'}
          </button>
        </div>
        {forecastError && (
          <p role="alert" className="packing-error">
            天气和推荐暂时无法更新，请稍后重试。
          </p>
        )}
        {!weather && refreshing && <p role="status">正在获取天气…</p>}
        {weather &&
          (weather.days.length ? (
            <>
              <ul className="packing-weather-days">
                {weather.days.map((day) => (
                  <li key={day.date}>
                    <time dateTime={day.date}>
                      {Number(day.date.slice(5, 7))}月{Number(day.date.slice(8))}日
                    </time>
                    <span>
                      {day.dayWeather === day.nightWeather
                        ? day.dayWeather
                        : day.dayWeather + '转' + day.nightWeather}
                    </span>
                    <strong>
                      {day.low}～{day.high}℃
                    </strong>
                  </li>
                ))}
              </ul>
              {weather.source && (
                <small>
                  高德天气
                  {weather.reportTime &&
                    ' · ' + weather.reportTime.slice(5, 16).replace('T', ' ') + ' 发布'}
                </small>
              )}
            </>
          ) : (
            <p>
              {weather.status === 'out_of_range'
                ? '出行日期暂无预报，请临近出发时查看。'
                : '暂时无法获取出行天气。'}
            </p>
          ))}
      </section>

      <section className="packing-saved" aria-label="我的行李">
        <div className="packing-heading">
          <h3>
            我的行李{alerts.packing > 0 && <i className="trip-alert-dot" aria-hidden="true" />}
          </h3>
          {list && (
            <span>{items.length ? '已装好 ' + completed + ' / ' + items.length : '暂无物品'}</span>
          )}
        </div>
        {!list && !error && <p role="status">正在读取清单…</p>}
        {items.length > 0 && (
          <progress aria-label="行李打包进度" value={completed} max={items.length} />
        )}
        <form className="trip-packing-add" onSubmit={(e) => void addCustom(e)}>
          <input
            aria-label="自定义行李物品"
            placeholder="输入物品名称"
            maxLength={60}
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            disabled={locked}
          />
          <button type="submit" disabled={!custom.trim() || locked}>
            添加
          </button>
        </form>
        {items.length > 0 && (
          <ul>
            {items.map((item) => (
              <li key={item.id} className={item.packed ? 'is-packed' : ''}>
                <label>
                  <input
                    type="checkbox"
                    aria-label={`已装好：${item.label}`}
                    checked={item.packed}
                    disabled={locked}
                    onChange={(event) => void togglePacked(item.id, event.target.checked)}
                  />
                  <span>
                    {item.label}
                    {alerts.packing > 0 && !item.packed && (
                      <i className="trip-alert-dot" aria-hidden="true" />
                    )}
                  </span>
                </label>
                <button
                  type="button"
                  aria-label={`移除${item.label}`}
                  disabled={locked}
                  onClick={() =>
                    void change(() => api.removePacking(trip.id, item.id), '已移除物品')
                  }
                >
                  移除
                </button>
              </li>
            ))}
          </ul>
        )}
        {error && (
          <div role="alert" className="packing-error">
            {error}
            {!list && (
              <button type="button" onClick={() => setReload((n) => n + 1)}>
                重新读取
              </button>
            )}
          </div>
        )}
        <span className="packing-feedback" role="status">
          {feedback}
        </span>
      </section>

      <details className="packing-fold">
        <summary>
          推荐物品
          <small>
            {!suggestions
              ? refreshing
                ? '加载中'
                : '暂无推荐'
              : available.length
                ? available.length + ' 件可选'
                : '已全部加入'}
          </small>
        </summary>
        {available.length > 0 && (
          <>
            <div className="packing-select-actions">
              <button
                type="button"
                disabled={locked || refreshing}
                onClick={() =>
                  setSelected(
                    selectedIds.length === available.length
                      ? new Set()
                      : new Set(available.map((item) => item.id)),
                  )
                }
              >
                {selectedIds.length === available.length ? '取消全选' : '全选'}
              </button>
              <button
                type="button"
                disabled={locked || refreshing || !selectedIds.length}
                className="packing-add-selected"
                onClick={() =>
                  void change(
                    () => api.addPacking(trip.id, { suggestionIds: selectedIds }),
                    '已添加推荐物品',
                  )
                }
              >
                加入清单{selectedIds.length > 0 ? `（${selectedIds.length}）` : ''}
              </button>
            </div>
            {Object.entries(groups).map(([key, title]) => {
              const values = available.filter(
                ({ group }) =>
                  (group === 'season' ? 'weather' : group === 'stay' ? 'itinerary' : group) === key,
              );
              if (!values.length) return null;
              return (
                <section className="packing-suggestion-group" key={key}>
                  <h4>{title}</h4>
                  {values.map((item) => (
                    <label key={item.id}>
                      <input
                        type="checkbox"
                        aria-label={`选择建议：${item.label}`}
                        checked={selected.has(item.id)}
                        disabled={locked || refreshing}
                        onChange={(event) => {
                          const checked = event.target.checked;
                          setSelected((current) => {
                            const next = new Set(current);
                            if (checked) next.add(item.id);
                            else next.delete(item.id);
                            return next;
                          });
                        }}
                      />
                      {item.label}
                    </label>
                  ))}
                </section>
              );
            })}
          </>
        )}
      </details>
    </div>
  );
}
