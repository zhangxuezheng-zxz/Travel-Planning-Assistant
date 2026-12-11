import { useEffect, useState } from 'react';
import type { Trip, TripList } from '@travel/shared';
import type { ApiClient } from '../../lib/api-client';

export function tripLabel(trip: Trip, city?: string) {
  return trip.title === '我的旅行' && city ? `${city.replace(/市$/, '')}之旅` : trip.title;
}

export default function ChatTripPicker({
  client,
  selected,
  cityNames,
  onSelect,
}: {
  client: ApiClient;
  selected: Trip | null;
  cityNames: ReadonlyMap<string, string>;
  onSelect: (trip: Trip | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<TripList | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!open) return;
    const abort = new AbortController();
    setResult(null);
    setError('');
    client
      .request<TripList>(`/trips?page=${page}&pageSize=10`, { signal: abort.signal })
      .then((data) => {
        if (!abort.signal.aborted) setResult(data);
      })
      .catch(() => {
        if (!abort.signal.aborted) setError('行程列表读取失败。');
      });
    return () => abort.abort();
  }, [open, page, retry, client]);
  function choose(trip: Trip | null) {
    onSelect(trip);
    setOpen(false);
  }
  return (
    <div className="chat-trip-picker">
      <div className="chat-heading">
        <h2>AI 旅行问答</h2>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => {
            setPage(1);
            setOpen(!open);
          }}
        >
          {selected ? '切换行程' : '导入行程'}
        </button>
      </div>
      {selected && (
        <div className="chat-trip-toolbar">
          <span>已导入 · {tripLabel(selected, cityNames.get(selected.planningInput.cityId))}</span>
          <button type="button" onClick={() => choose(null)}>
            取消导入
          </button>
        </div>
      )}
      {open && (
        <section className="chat-trip-list" aria-label="选择行程">
          {error ? (
            <p role="alert">
              {error}
              <button type="button" onClick={() => setRetry((n) => n + 1)}>
                重试
              </button>
            </p>
          ) : !result ? (
            <p role="status">正在读取行程…</p>
          ) : (
            <>
              {!result.items.length && <p>还没有保存的行程。</p>}
              {result.items.map((trip) => (
                <button
                  type="button"
                  key={trip.id}
                  aria-pressed={trip.id === selected?.id}
                  onClick={() => choose(trip)}
                >
                  <strong>{tripLabel(trip, cityNames.get(trip.planningInput.cityId))}</strong>
                  <small>
                    {[trip.planningInput.startDate, trip.planningInput.endDate]
                      .filter(Boolean)
                      .join(' — ') || '日期待定'}{' '}
                    · {trip.status === 'draft' ? '草稿' : '已规划'}
                  </small>
                </button>
              ))}
              {result.total > 10 && (
                <div className="chat-trip-toolbar">
                  <button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>
                    上一页
                  </button>
                  <button
                    type="button"
                    disabled={page * 10 >= result.total}
                    onClick={() => setPage(page + 1)}
                  >
                    下一页
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
