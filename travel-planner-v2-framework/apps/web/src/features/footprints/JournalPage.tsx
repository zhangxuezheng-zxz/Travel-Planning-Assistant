import { useAccount } from '../shell/account-settings';
import { useState } from 'react';
import type { FormEvent } from 'react';
import type { Journal, MediaAsset } from '@travel/shared';
import { ApiError, type ApiClient } from '../../lib/api-client';
import { compressImageFile, ImageCompressError } from '../../lib/compress-image';

import { JournalMediaView, LocalPreview, RemoveAttachment } from './MediaPreview';

interface JournalDraft {
  footprintId: string;
  title: string;
  body: string;
  mediaIds: string[];
}

export default function JournalPage({
  client,
  journals,
  onChanged,
}: {
  client: ApiClient;
  journals: Journal[];
  onChanged: () => void;
}) {
  const [message, setMessage] = useState('');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Journal | null>(null);
  const [draft, setDraft] = useState<JournalDraft>({
    footprintId: '',
    title: '',
    body: '',
    mediaIds: [],
  });
  const [busy, setBusy] = useState(false);
  const account = useAccount();
  const [files, setFiles] = useState<File[]>([]);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  function openEdit(journal: Journal) {
    setEditing(journal);
    setFiles([]);
    setDraft({
      footprintId: journal.footprintId,
      title: journal.title ?? '',
      body: journal.body,
      mediaIds: journal.mediaIds ?? [],
    });
    setMessage('');
    setOpen(true);
  }

  function closeEditor() {
    setOpen(false);
    setEditing(null);
    setMessage('');
  }

  async function removeImage(id: string) {
    if (!editing || busy) return;
    if (!editing.mediaIds.includes(id)) {
      setDraft((current) => ({
        ...current,
        mediaIds: current.mediaIds.filter((item) => item !== id),
      }));
      return;
    }
    const previous = draft.mediaIds;
    const remaining = previous.filter((item) => item !== id);
    setDraft((current) => ({ ...current, mediaIds: remaining }));
    setBusy(true);
    setMessage('');
    try {
      await client.request(`/journals/${editing.id}`, {
        method: 'PATCH',
        body: { mediaIds: editing.mediaIds.filter((item) => item !== id) },
      });
      setEditing({ ...editing, mediaIds: editing.mediaIds.filter((item) => item !== id) });
      onChanged();
    } catch (error) {
      setDraft((current) => ({ ...current, mediaIds: previous }));
      setMessage(error instanceof ApiError ? error.message : '移除失败，请重试。');
    } finally {
      setBusy(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.footprintId) {
      setMessage('请选择手账关联的足迹。');
      return;
    }
    if (!draft.body.trim()) {
      setMessage('请填写手账正文。');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      if (!editing) return;
      const mediaIds = [...draft.mediaIds];
      for (const file of files) {
        const data = new FormData();
        data.set('file', await compressImageFile(file));
        const asset = await client.request<MediaAsset>('/media', { body: data });
        mediaIds.push(asset.id);
        setDraft((current) => ({ ...current, mediaIds: [...current.mediaIds, asset.id] }));
        setFiles((current) => current.slice(1));
      }
      await client.request(`/journals/${editing.id}`, {
        method: 'PATCH',
        body: {
          title: draft.title.trim() || null,
          body: draft.body.trim(),
          mediaIds,
        },
      });
      setOpen(false);
      setEditing(null);
      setMessage('手账已保存。');
      onChanged();
    } catch (failure) {
      setMessage(
        failure instanceof ApiError || failure instanceof ImageCompressError
          ? failure.message
          : '保存失败，请稍后重试。',
      );
    } finally {
      setBusy(false);
    }
  }

  async function remove(journal: Journal) {
    setBusy(true);
    setConfirmId(null);
    setMessage('');
    try {
      await client.request(`/journals/${journal.id}`, { method: 'DELETE' });
      setMessage('手账已删除。');
      onChanged();
    } catch (failure) {
      setMessage(failure instanceof ApiError ? failure.message : '删除失败，请稍后重试。');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="journal-page" aria-label="旅行手账">
      {message && (
        <p role="status" className="footprint-message">
          {message}
        </p>
      )}

      {open && (
        <form className="journal-editor" onSubmit={save}>
          <h3>编辑回忆随笔</h3>
          <label>
            标题（选填）
            <input
              maxLength={120}
              value={draft.title}
              onChange={(event) => setDraft({ ...draft, title: event.target.value })}
              placeholder="给这段回忆起个标题"
            />
          </label>
          <label>
            正文（必填）
            <textarea
              required
              rows={5}
              maxLength={20000}
              value={draft.body}
              onChange={(event) => setDraft({ ...draft, body: event.target.value })}
              placeholder="今天看到了什么？有什么想记住的瞬间……"
            />
          </label>

          <div className="journal-media-field">
            <div className="footprint-existing-media">
              {draft.mediaIds.map((id, index) => (
                <div className="media-edit-tile" key={id}>
                  <JournalMediaView client={client} mediaId={id} />
                  <RemoveAttachment
                    name={`第 ${index + 1} 张图片`}
                    disabled={busy}
                    onRemove={() => void removeImage(id)}
                  />
                </div>
              ))}
              {files.map((file, index) => (
                <div className="media-edit-tile" key={`${file.name}-${index}`}>
                  <LocalPreview file={file} />
                  <RemoveAttachment
                    name={file.name}
                    disabled={busy}
                    onRemove={() => setFiles((current) => current.filter((_, i) => i !== index))}
                  />
                </div>
              ))}
            </div>
            <label className="journal-upload">
              ＋ 添加图片（{draft.mediaIds.length + files.length}/9）
              <input
                type="file"
                onClick={(event) => {
                  if (!account?.allowMedia()) event.preventDefault();
                }}
                multiple
                accept="image/jpeg,image/png,image/webp"
                disabled={busy || draft.mediaIds.length + files.length >= 9}
                onChange={(event) => {
                  const picked = Array.from(event.target.files ?? []);
                  setFiles((current) =>
                    [...current, ...picked].slice(0, 9 - draft.mediaIds.length),
                  );
                  event.target.value = '';
                }}
              />
            </label>
            <p className="field-hint">每篇最多 9 张图片。</p>
          </div>

          <div className="footprint-actions">
            <button
              type="button"
              className="secondary-button"
              disabled={busy}
              onClick={closeEditor}
            >
              取消
            </button>
            <button type="submit" className="primary-button" disabled={busy}>
              {busy ? '保存中…' : '保存手账'}
            </button>
          </div>
        </form>
      )}

      {journals.length > 0 && (
        <div className="journal-list">
          {journals.map((journal) => (
            <article key={journal.id} className="journal-card">
              <h3>{journal.title || '未命名手账'}</h3>

              <p
                className={`journal-body${expandedId !== journal.id ? ' journal-body-collapsed' : ''}`}
              >
                {journal.body}
              </p>
              {journal.mediaIds.length > 0 && (
                <div
                  className={`journal-media-grid ${
                    journal.mediaIds.length === 1
                      ? 'count-1'
                      : journal.mediaIds.length === 2
                        ? 'count-2'
                        : 'count-3'
                  }`}
                >
                  {journal.mediaIds.map((mediaId) => (
                    <JournalMediaView key={mediaId} client={client} mediaId={mediaId} />
                  ))}
                </div>
              )}
              <div className="footprint-actions">
                <button
                  type="button"
                  className="secondary-button"
                  disabled={busy || open}
                  onClick={() => setExpandedId(expandedId === journal.id ? null : journal.id)}
                >
                  {expandedId === journal.id ? '收起' : '查看'}
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  disabled={busy || open}
                  onClick={() => openEdit(journal)}
                >
                  编辑
                </button>
                {confirmId === journal.id ? (
                  <>
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={busy || open}
                      onClick={() => void remove(journal)}
                    >
                      确认删除
                    </button>
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={busy || open}
                      onClick={() => setConfirmId(null)}
                    >
                      取消
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={busy || open}
                    onClick={() => setConfirmId(journal.id)}
                  >
                    删除
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
