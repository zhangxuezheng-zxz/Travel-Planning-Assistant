import { useEffect, useMemo, useRef, useState } from 'react';
import type { Place, Trip, TripStay } from '@travel/shared';
import { distance } from '@travel/shared/trip-logistics';
import { TripApiError } from './trip-draft-client';
import { tripErrorMessage } from './trip-errors';
import './trip-adjustments.css';

export default function TripScenicAdjustment({
  trip,
  places,
  date,
  hotel,
  initialPlaceIds,
  onStart,
  onPrepare,
  ready,
  verificationMessage,
  onClose,
}: {
  trip: Trip;
  places: Place[];
  date: string;
  hotel?: TripStay | null;
  initialPlaceIds?: string[];
  onStart: (placeIds: string[]) => Promise<void>;
  onPrepare: (placeIds: string[]) => void;
  ready: boolean;
  verificationMessage: string;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [chosen, setChosen] = useState(
    () => new Set(initialPlaceIds ?? trip.planningInput.selectedPlaceIds),
  );
  const dayIds = trip.days.find((d) => d.date === date)?.items.map((i) => i.placeId) ?? [];
  const anchors = places.filter((p) => dayIds.includes(p.id) && p.coordinates);
  const [anchorId, setAnchorId] = useState(anchors[0]?.id ?? 'hotel');
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submitting = useRef(false);
  useEffect(() => {
    const trigger = document.activeElement;
    dialog.current?.showModal();
    return () => {
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, []);
  const anchor = anchors.find((p) => p.id === anchorId) ?? hotel?.location;
  const candidates = useMemo(
    () =>
      places
        .filter(
          (p) =>
            p.source === 'curated' &&
            p.coordinates &&
            !trip.planningInput.selectedPlaceIds.includes(p.id) &&
            `${p.name} ${p.address} ${p.district}`
              .toLowerCase()
              .includes(query.trim().toLowerCase()),
        )
        .map((place) => ({ place, km: anchor ? distance(anchor, place) : null }))
        .sort(
          (a, b) =>
            (a.km ?? Infinity) - (b.km ?? Infinity) ||
            a.place.name.localeCompare(b.place.name, 'zh'),
        )
        .slice(0, 12),
    [places, trip, query, anchor],
  );
  function toggle(id: string, checked: boolean) {
    const next = new Set(chosen);
    if (checked) next.add(id);
    else next.delete(id);
    setChosen(next);
    onPrepare([...next]);
  }
  const removed = trip.planningInput.selectedPlaceIds.filter((id) => !chosen.has(id)).length;
  const added = [...chosen].filter(
    (id) => !trip.planningInput.selectedPlaceIds.includes(id),
  ).length;
  async function save() {
    if (submitting.current || !chosen.size || chosen.size > 100) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      await onStart([...chosen]);
      onClose();
    } catch (failure) {
      let detail = '';
      if (
        failure instanceof TripApiError &&
        failure.details &&
        typeof failure.details === 'object' &&
        'placeIds' in failure.details
      ) {
        const ids = failure.details.placeIds;
        if (Array.isArray(ids)) {
          const names = places.filter((p) => ids.includes(p.id)).map((p) => p.name);
          if (names.length) detail = ' 尚未排入：' + names.join('、') + '。';
        }
      }
      setError(tripErrorMessage(failure) + detail);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  function row(place: Place, km?: number | null) {
    return (
      <label className="trip-adjust-choice" key={place.id}>
        <input
          type="checkbox"
          checked={chosen.has(place.id)}
          disabled={busy || (!chosen.has(place.id) && chosen.size >= 100)}
          onChange={(event) => toggle(place.id, event.target.checked)}
        />
        <span>
          <strong>{place.name}</strong>
          <small>
            {[
              place.district,
              `游览 ${place.suggestedDurationMinutes} 分钟`,
              km != null ? `距参考点直线约 ${km.toFixed(1)} 公里` : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </small>
        </span>
      </label>
    );
  }
  return (
    <dialog
      ref={dialog}
      className="trip-adjust-dialog"
      aria-labelledby="trip-adjust-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <header>
        <div>
          <span>{date} · 调整景点</span>
          <h2 id="trip-adjust-title">调整景点与排程</h2>
          <p>
            取消勾选较远的景点，或选择附近景点替换。选择时会提前核实高德交通；确认后保存新的分日与时间，酒店、交通票与固定活动保留。
          </p>
        </div>
        <button type="button" aria-label="关闭景点调整" disabled={busy} onClick={onClose}>
          ×
        </button>
      </header>
      <div className="trip-adjust-body">
        <h3>已选景点 · {chosen.size} 个</h3>
        <p>取消勾选仅修改本次选择，确认并成功规划后才会保存。</p>
        {trip.days.map((day, index) => (
          <section key={day.date} data-current={day.date === date}>
            <h4>
              第 {index + 1} 天 · {day.date}
              {day.date === date ? ' · 当前日期' : ''}
            </h4>
            {day.items
              .map((item) => places.find((p) => p.id === item.placeId))
              .filter((p): p is Place => !!p)
              .map((p) => row(p))}
          </section>
        ))}
        <h3>附近可替换景点</h3>
        <label className="trip-adjust-field">
          距离参考点
          <select
            value={anchorId}
            onChange={(event) => setAnchorId(event.target.value)}
            disabled={busy}
          >
            {anchors.map((p) => (
              <option value={p.id} key={p.id}>
                {p.name}
              </option>
            ))}
            {hotel?.location && <option value="hotel">出发酒店 · {hotel.name}</option>}
            {!anchors.length && !hotel?.location && <option value="hotel">暂无已定位参考点</option>}
          </select>
        </label>
        <label className="trip-adjust-field">
          搜索景点
          <input
            type="search"
            value={query}
            disabled={busy}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索数据库中的景点名称或区域"
          />
        </label>
        <p>按直线距离排序供选点参考，选择变化后会提前核实实际交通与分日安排。</p>
        {candidates.map(({ place, km }) => row(place, km))}
        {!candidates.length && <p>未找到可替换景点，可更换参考点或搜索词。</p>}
        {added > 0 && (
          <section>
            <h4>本次新增</h4>
            {places
              .filter(
                (p) => chosen.has(p.id) && !trip.planningInput.selectedPlaceIds.includes(p.id),
              )
              .map((p) => row(p))}
          </section>
        )}
      </div>
      <footer>
        <p role="status">{verificationMessage}</p>
        <p>
          移除 {removed} 个 · 新增 {added} 个。排不下或查询失败时保留原行程。
        </p>
        {error && (
          <p role="alert" className="workspace-error">
            {error}
          </p>
        )}
        <div>
          <button type="button" disabled={busy} onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="workspace-primary"
            disabled={busy || !ready || !chosen.size || chosen.size > 100}
            onClick={() => void save()}
          >
            {busy ? '正在保存…' : ready ? '确认选择并重新规划' : '等待高德核实'}
          </button>
        </div>
      </footer>
    </dialog>
  );
}
