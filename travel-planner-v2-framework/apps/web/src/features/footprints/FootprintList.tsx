import JournalPage from './JournalPage';
import { useState } from 'react';
import type { FootprintEntry, Journal, Trip } from '@travel/shared';
import { ApiError, type ApiClient } from '../../lib/api-client';

import { FootprintMediaView, JournalMediaView } from './MediaPreview';

export interface FootprintListProps {
  client: ApiClient;
  items: FootprintEntry[];
  journals: Journal[];
  /** 全部行程，用于把 tripIds 显示成行程名。 */
  trips?: Trip[];
  onChanged: () => void;
  /** 点击「编辑」时交给宿主，用统一表单打开（预填）。 */
  onEdit?: (entry: FootprintEntry) => void;
}

export default function FootprintList({
  client,
  items,
  journals,
  trips = [],
  onChanged,
  onEdit,
}: FootprintListProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [confirmId, setConfirmId] = useState<string | null>(null);

  async function remove(entry: FootprintEntry) {
    setBusy(true);
    setConfirmId(null);
    setMessage('');
    try {
      await client.request(`/footprints/${entry.id}`, { method: 'DELETE' });
      setMessage('足迹已删除。');
      onChanged?.();
    } catch (failure) {
      setMessage(failure instanceof ApiError ? failure.message : '删除失败，请稍后重试。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="footprint-list" aria-label="足迹列表">
      {message && (
        <p role="status" className="footprint-message">
          {message}
        </p>
      )}

      {items.length === 0 ? (
        <div className="empty-journal">
          <span>这里还没有回忆。</span>
        </div>
      ) : (
        <ul className="footprint-entries">
          {items.map((entry) => {
            const expanded = expandedId === entry.id;
            const names = entry.places?.map((place) => place.name).join('、') || entry.placeName;
            const regions =
              [
                ...new Set(
                  (entry.places ?? [entry])
                    .map((place) =>
                      [...new Set([place.provinceName, place.cityName].filter(Boolean))].join(
                        ' · ',
                      ),
                    )
                    .filter(Boolean),
                ),
              ].join('、') || entry.placeAddress;
            const linked = journals.filter((j) => j.footprintId === entry.id);
            const tripNames = (entry.tripIds ?? [])
              .map((id) => trips.find((trip) => trip.id === id)?.title)
              .filter((title): title is string => Boolean(title));
            const gallery = [
              ...entry.media.map((media) => (
                <FootprintMediaView key={media.id} client={client} media={media} />
              )),
              ...linked.flatMap((j) =>
                j.mediaIds.map((id) => (
                  <JournalMediaView key={`${j.id}:${id}`} client={client} mediaId={id} />
                )),
              ),
            ];
            const shown = expanded ? gallery.slice(0, entry.media.length) : gallery.slice(0, 5);
            return (
              <li key={entry.id} className="footprint-entry">
                <button
                  type="button"
                  className="footprint-entry-main"
                  onClick={() => setExpandedId(expandedId === entry.id ? null : entry.id)}
                >
                  <span className="memory-entry-heading">
                    <span>
                      {entry.title && <strong>{entry.title}</strong>}
                      {names && names !== regions && <small>{names}</small>}
                    </span>
                    <small className="memory-entry-location">
                      <time dateTime={entry.recordedOn}>{entry.recordedOn}</time>
                      {regions && <span>{regions}</span>}
                    </small>
                  </span>
                  {entry.text && <p>{entry.text}</p>}
                </button>
                {((entry.tags ?? []).length > 0 || tripNames.length > 0) && (
                  <div className="footprint-taxonomy" aria-label="标签与行程分类">
                    {(entry.tags ?? []).map((tag) => (
                      <span className="footprint-tag" key={tag}>
                        # {tag}
                      </span>
                    ))}
                    {tripNames.map((title) => (
                      <span className="footprint-trip" key={title}>
                        行程 · {title}
                      </span>
                    ))}
                  </div>
                )}

                {shown.length > 0 && (
                  <div
                    className="memory-gallery"
                    style={{
                      gridTemplateColumns: `repeat(${Math.min(shown.length, 5)},minmax(0,1fr))`,
                    }}
                  >
                    {shown.map((item, index) => (
                      <div key={item.key} className="memory-tile">
                        {item}
                        {!expanded && index === 4 && gallery.length > 5 && (
                          <button
                            type="button"
                            aria-label={`展开全部 ${gallery.length} 个附件`}
                            onClick={() => setExpandedId(entry.id)}
                          >
                            +{gallery.length - 5}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                <div className="footprint-actions">
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={busy}
                    onClick={() => setExpandedId(expandedId === entry.id ? null : entry.id)}
                  >
                    {expanded ? '收起' : '展开'}
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={busy}
                    onClick={() => onEdit?.(entry)}
                  >
                    编辑
                  </button>
                  {confirmId === entry.id ? (
                    <>
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={busy}
                        onClick={() => void remove(entry)}
                      >
                        确认删除整条回忆
                      </button>
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={busy}
                        onClick={() => setConfirmId(null)}
                      >
                        取消
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={busy}
                      onClick={() => setConfirmId(entry.id)}
                    >
                      删除
                    </button>
                  )}
                </div>

                {expandedId === entry.id && (
                  <div className="footprint-entry-detail">
                    <JournalPage
                      client={client}
                      journals={journals.filter((j) => j.footprintId === entry.id)}
                      onChanged={onChanged}
                    />
                    {entry.placeAddress && (
                      <p className="footprint-page-summary">{entry.placeAddress}</p>
                    )}
                    <p className="footprint-page-note">
                      坐标 {entry.longitude.toFixed(5)}, {entry.latitude.toFixed(5)}（
                      {entry.coordinateSystem}）
                    </p>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
