import JournalPage from './JournalPage';
import { useState, type FormEvent } from 'react';
import type { FootprintEntry, Journal } from '@travel/shared';
import { ApiError, type ApiClient } from '../../lib/api-client';

import { FootprintMediaView, JournalMediaView } from './MediaPreview';

export interface FootprintListProps {
  client: ApiClient;
  items: FootprintEntry[];
  journals: Journal[];
  onChanged: () => void;
  onTagsChanged?: (id: string, tags: string[]) => void;
  emptyMessage?: string;
  /** 点击「编辑」时交给宿主，用统一表单打开（预填）。 */
  onEdit?: (entry: FootprintEntry) => void;
}

export default function FootprintList({
  client,
  items,
  journals,
  onChanged,
  onTagsChanged,
  emptyMessage = '这里还没有回忆。',
  onEdit,
}: FootprintListProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [tagEditor, setTagEditor] = useState<{ id: string; text: string; error: string } | null>(
    null,
  );

  async function saveTags(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!tagEditor || busy) return;
    const { id, text } = tagEditor;
    const tags = text
      .split(/[,，、\n]/)
      .map((tag) => tag.trim())
      .filter(Boolean);
    setBusy(true);
    try {
      const result = await client.request<{ tags: string[] }>(`/footprints/${id}/tags`, {
        method: 'PATCH',
        body: { tags },
      });
      onTagsChanged?.(id, result.tags);
      setTagEditor(null);
    } catch (failure) {
      setTagEditor({
        id,
        text,
        error: failure instanceof ApiError ? failure.message : '标签保存失败，请重试。',
      });
    } finally {
      setBusy(false);
    }
  }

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
          <span>{emptyMessage}</span>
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
                {!!entry.tags?.length && (
                  <ul className="memory-entry-tags" aria-label="回忆标签">
                    {entry.tags.map((tag) => (
                      <li key={tag}>#{tag}</li>
                    ))}
                  </ul>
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
                  {onTagsChanged && (
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={busy}
                      aria-expanded={tagEditor?.id === entry.id}
                      onClick={() =>
                        setTagEditor(
                          tagEditor?.id === entry.id
                            ? null
                            : { id: entry.id, text: entry.tags?.join('，') ?? '', error: '' },
                        )
                      }
                    >
                      编辑标签
                    </button>
                  )}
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

                {tagEditor?.id === entry.id && (
                  <form className="memory-tag-editor" onSubmit={(event) => void saveTags(event)}>
                    <label>
                      回忆标签
                      <input
                        autoFocus
                        placeholder="用逗号分隔标签"
                        value={tagEditor.text}
                        onChange={(event) =>
                          setTagEditor({ id: entry.id, text: event.target.value, error: '' })
                        }
                        disabled={busy}
                      />
                    </label>
                    <div className="footprint-actions">
                      <button
                        className="secondary-button"
                        type="button"
                        disabled={busy}
                        onClick={() => setTagEditor(null)}
                      >
                        取消
                      </button>
                      <button className="primary-button" type="submit" disabled={busy}>
                        {busy ? '正在保存…' : '保存标签'}
                      </button>
                    </div>
                    {tagEditor.error && <p role="alert">{tagEditor.error}</p>}
                  </form>
                )}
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
