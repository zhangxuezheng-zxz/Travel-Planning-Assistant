import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { FootprintPlaceSearchResult, Trip, TripStay, TripStayList } from '@travel/shared';
import type { TripDraftApi } from './trip-draft-client';
import { TripApiError } from './trip-draft-client';
import './trip-stays.css';
import { nextStayDate } from './trip-stays';

function stayDates(start: string, end: string) {
  const nights = Math.round((Date.parse(end) - Date.parse(start)) / 86400000);
  const format = (date: string) =>
    start.slice(0, 4) === end.slice(0, 4)
      ? `${Number(date.slice(5, 7))}月${Number(date.slice(8))}日`
      : date;
  return `${format(start)} – ${format(end)} · ${nights} 晚`;
}

export default function TripStayPanel({
  trip,
  api,
  value,
  onChange,
  onLocate,
  loadError,
  onReload,
  editRequest,
}: {
  trip: Trip;
  api: TripDraftApi;
  value: TripStayList;
  onChange: (value: TripStayList) => void;
  onLocate: (id: string) => void;
  loadError: string;
  onReload: () => void;
  editRequest?: { id: string; version: number; referenceName?: string };
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const defaultCheckOut =
    trip.planningInput.endDate === trip.planningInput.startDate
      ? nextStayDate(trip.planningInput.endDate ?? '')
      : (trip.planningInput.endDate ?? '');
  const [checkIn, setCheckIn] = useState(trip.planningInput.startDate ?? '');
  const [checkOut, setCheckOut] = useState(defaultCheckOut);
  const [poiId, setPoiId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<FootprintPlaceSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const editor = useRef<HTMLFormElement>(null);
  const hotelName = useRef<HTMLInputElement>(null);
  const handledEdit = useRef<number | null>(null);
  useEffect(() => {
    setResults([]);
    if (query.trim().length < 2) {
      setSearching(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setSearching(true);
      api
        .searchStayLocations(trip.id, query.trim().slice(0, 80), controller.signal)
        .then((items) => {
          if (!controller.signal.aborted) {
            setResults(items);
            setMessage(items.length ? '' : '没有找到地点。可补充名称、地址，或仅保存文字。');
          }
        })
        .catch(() => {
          if (!controller.signal.aborted)
            setMessage('地点搜索暂不可用，可仅保存文字；不会生成地图位置。');
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearching(false);
        });
    }, 350);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [api, trip.id, query]);
  function reset() {
    setEditing(null);
    setName('');
    setAddress('');
    setPoiId(null);
    setQuery('');
    setDeleting(null);
    setCheckIn(trip.planningInput.startDate ?? '');
    setCheckOut(defaultCheckOut);
  }
  function edit(stay: TripStay) {
    setEditing(stay.id);
    setName(stay.name);
    setAddress(stay.address);
    setPoiId(stay.location?.poiId ?? null);
    setCheckIn(stay.checkInDate ?? trip.planningInput.startDate ?? '');
    setCheckOut(stay.checkOutDate ?? defaultCheckOut);
    setMessage('');
    setQuery('');
  }
  useEffect(() => {
    if (!editRequest || handledEdit.current === editRequest.version) return;
    const stay = value.items.find((item) => item.id === editRequest.id);
    if (!stay) return;
    handledEdit.current = editRequest.version;
    edit(stay);
    const frame = window.requestAnimationFrame(() => {
      editor.current?.scrollIntoView({ block: 'start' });
      hotelName.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [editRequest, value.items]);
  async function failed(error: unknown) {
    if (error instanceof TripApiError && error.status === 409) {
      setMessage(error.message + '，请检查当前列表后重新保存。');
      onReload();
    } else setMessage(error instanceof Error ? error.message : '保存失败，请重试。');
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const next = await api.saveStay(
        trip.id,
        {
          expectedRevision: value.revision,
          name: name.trim(),
          address: address.trim(),
          checkInDate: checkIn,
          checkOutDate: checkOut,
          poiId,
        },
        editing ?? undefined,
      );
      onChange(next);
      reset();
      setMessage(poiId ? '住宿与地图位置已保存。' : '住宿已保存，仅记录文字位置。');
    } catch (error) {
      await failed(error);
    } finally {
      setBusy(false);
    }
  }
  async function remove(id: string) {
    setBusy(true);
    try {
      onChange(await api.removeStay(trip.id, value.revision, id));
      if (editing === id) reset();
      setDeleting(null);
      setMessage('住宿已删除，地图与每日安排已同步。');
    } catch (error) {
      await failed(error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="trip-stays">
      {loadError && (
        <div role="alert">
          {loadError}{' '}
          <button type="button" onClick={onReload}>
            重新读取
          </button>
        </div>
      )}
      {value.items.length > 0 && (
        <div className="trip-stays-list">
          {value.items.map((stay) => (
            <article key={stay.id} className="trip-stay-entry">
              <span className="trip-stay-eyebrow">
                {stay.checkInDate && stay.checkOutDate
                  ? stayDates(stay.checkInDate, stay.checkOutDate)
                  : '原有住宿 · 待补日期'}
              </span>
              <h4 className="stay-scroll" tabIndex={0} title={stay.name}>
                {stay.name}
              </h4>
              <p className="stay-scroll" tabIndex={0} title={stay.address}>
                {stay.address || '未填写详细地址'}
              </p>
              <small>{stay.location ? '已定位到高德地点' : '仅保存文字，尚未定位'}</small>
              <div className="trip-stay-entry-actions">
                {stay.location && (
                  <button type="button" onClick={() => onLocate(stay.id)}>
                    地图查看
                  </button>
                )}
                <button type="button" disabled={busy} onClick={() => edit(stay)}>
                  编辑
                </button>
                <button type="button" disabled={busy} onClick={() => setDeleting(stay.id)}>
                  删除
                </button>
              </div>
              {deleting === stay.id && (
                <div className="trip-stay-delete" role="group" aria-label={`确认删除${stay.name}`}>
                  <p>删除这段住宿？景点和其他安排会保留。</p>
                  <button type="button" disabled={busy} onClick={() => void remove(stay.id)}>
                    确认删除
                  </button>
                  <button type="button" disabled={busy} onClick={() => setDeleting(null)}>
                    取消
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
      <form
        ref={editor}
        className="trip-tools-form trip-stay-editor"
        onSubmit={(event) => void save(event)}
      >
        {value.items.length > 0 && <h4>{editing ? '编辑住宿' : '添加一段住宿'}</h4>}
        {editing && editRequest?.referenceName && (
          <p className="trip-tool-note">
            当天参考点：{editRequest.referenceName}
            。更换酒店不会自动修改原行程时间。
          </p>
        )}
        <div className="trip-stay-dates">
          <label>
            入住日期
            <input
              aria-label="入住日期"
              type="date"
              value={checkIn}
              min={trip.planningInput.startDate ?? undefined}
              max={trip.planningInput.endDate ?? undefined}
              onChange={(e) => setCheckIn(e.target.value)}
              required
              disabled={busy}
            />
          </label>
          <label>
            退房日期
            <input
              aria-label="退房日期"
              type="date"
              value={checkOut}
              min={nextStayDate(checkIn) || undefined}
              max={nextStayDate(trip.planningInput.endDate ?? '') || undefined}
              onChange={(e) => setCheckOut(e.target.value)}
              required
              disabled={busy}
            />
          </label>
        </div>
        <label>
          酒店或住宿名称
          <input
            ref={hotelName}
            value={name}
            maxLength={120}
            required
            disabled={busy}
            placeholder="输入酒店名，搜索真实地点"
            onChange={(e) => {
              setName(e.target.value);
              setQuery(e.target.value);
              setPoiId(null);
            }}
          />
        </label>
        <label>
          住宿地址
          <input
            value={address}
            maxLength={255}
            disabled={busy}
            placeholder="选填，可按地址搜索"
            onChange={(e) => {
              setAddress(e.target.value);
              setQuery(e.target.value);
              setPoiId(null);
            }}
          />
        </label>
        {searching && <p role="status">正在查找地点…</p>}
        {!!results.length && (
          <ul className="trip-tool-list trip-stay-results" aria-label="住宿搜索结果">
            {results.map((result) => (
              <li key={result.poiId}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setName(result.name);
                    setAddress(result.address);
                    setPoiId(result.poiId);
                    setQuery('');
                    setMessage('已选择地点，保存时会由服务器核验。');
                  }}
                >
                  <strong>{result.name}</strong>
                  <small>{result.address}</small>
                </button>
              </li>
            ))}
          </ul>
        )}
        {(name.trim() || address.trim()) && (
          <p className="trip-tool-note">{poiId ? '已选择高德地点' : '未定位，仅保存文字。'}</p>
        )}
        {poiId && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setPoiId(null);
              setMessage('已改为仅保存文字，地图上不会生成位置。');
            }}
          >
            改为仅保存文字
          </button>
        )}
        <div className="trip-stay-entry-actions">
          <button
            type="submit"
            className="workspace-primary"
            disabled={busy || !!loadError || !trip.planningInput.startDate}
          >
            {busy ? '保存中…' : editing ? '保存修改' : '添加住宿'}
          </button>
          {editing && (
            <button type="button" onClick={reset} disabled={busy}>
              取消编辑
            </button>
          )}
        </div>
        {message && (
          <p role="status" className="trip-stay-feedback">
            {message}
          </p>
        )}
      </form>
    </div>
  );
}
