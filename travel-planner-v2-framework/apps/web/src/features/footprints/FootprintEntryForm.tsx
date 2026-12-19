import { useAccount } from '../shell/account-settings';
import { locateDevice } from '../../lib/device-preferences';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { FootprintEntry, FootprintPlaceSearchResult } from '@travel/shared';
import { ApiError, type ApiClient } from '../../lib/api-client';
import { compressImageFile, ImageCompressError } from '../../lib/compress-image';
import { saveMemory } from './memory-title';
import { describeGeolocationError } from '../../lib/geo-error';

/** 与服务端 MAX_FOOTPRINT_MEDIA 一致：一条足迹最多 100 个附件。 */
const MAX_FOOTPRINT_FILES = 100;

/** 与服务端 MAX_FOOTPRINT_TOTAL_BYTES 一致：单次上传总大小上限 300 MiB。 */
const MAX_FOOTPRINT_TOTAL_BYTES = 300 * 1024 * 1024;

function formatMb(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

function todayInShanghai(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

import { FootprintMediaView, LocalPreview, RemoveAttachment } from './MediaPreview';

export interface FootprintEntryFormProps {
  client: ApiClient;
  /** 保存成功后通知宿主刷新列表与地图。 */
  onMediaChanged?: () => void;
  onSaved?: () => void;
  /** 传入则为编辑模式（预填该足迹），不传为新建。 */
  initialEntry?: FootprintEntry | null;
  onCancel?: () => void;
}

export default function FootprintEntryForm({
  client,
  onSaved,
  onMediaChanged,
  initialEntry,
  onCancel,
}: FootprintEntryFormProps) {
  const editing = initialEntry ?? null;
  const locationOverridden = useRef(false);
  const [recordedOn, setRecordedOn] = useState(editing?.recordedOn ?? todayInShanghai());
  const [longitude, setLongitude] = useState(editing ? String(editing.longitude) : '');
  const [latitude, setLatitude] = useState(editing ? String(editing.latitude) : '');
  const [coordinateSystem, setCoordinateSystem] = useState<'WGS-84' | 'GCJ-02'>(
    editing?.coordinateSystem ?? 'WGS-84',
  );
  const [locationSource, setLocationSource] = useState<'automatic' | 'manual' | 'searched'>(
    editing?.poiId ? 'searched' : 'manual',
  );
  const [placeKeyword, setPlaceKeyword] = useState('');
  const [places, setPlaces] = useState<FootprintPlaceSearchResult[]>([]);
  const [placeSearchMessage, setPlaceSearchMessage] = useState('');
  const [selectedPlaces, setSelectedPlaces] = useState<FootprintPlaceSearchResult[]>(() => {
    if (editing?.places?.length) return editing.places;
    if (!editing?.poiId) return [];
    return [
      {
        poiId: editing.poiId,
        name: editing.placeName || editing.placeAddress || '原地点',
        address: editing.placeAddress || '',
        longitude: editing.mapLongitude ?? editing.longitude,
        latitude: editing.mapLatitude ?? editing.latitude,
        coordinateSystem: 'GCJ-02',
        provinceName: editing.provinceName,
        cityName: editing.cityName,
        provinceAdcode: editing.provinceAdcode,
        cityAdcode: editing.cityAdcode,
      },
    ];
  });
  const selectedPlace = selectedPlaces[0];
  const [locationMessage, setLocationMessage] = useState('');
  const [title, setTitle] = useState(editing?.title ?? '');
  const [text, setText] = useState(editing?.text ?? '');
  const [tags, setTags] = useState<string[]>(editing?.tags ?? []);
  const [tagDraft, setTagDraft] = useState('');
  const account = useAccount();
  const [files, setFiles] = useState<File[]>([]);
  const [removedMediaIds, setRemovedMediaIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const autoLocate = account?.autoLocate;
  useEffect(() => {
    if (editing || locationOverridden.current) return;
    if (!autoLocate) {
      setLocationMessage('请搜索地点或手动填写位置。');
      return;
    }
    let active = true;
    setLocationMessage('正在获取当前位置…');
    if (!navigator.geolocation) {
      setLocationMessage('浏览器不支持自动定位，请手动填写经纬度或搜索地点。');
      return;
    }
    locateDevice(
      ({ coords }) => {
        if (!active || locationOverridden.current) return;
        setLongitude(String(coords.longitude));
        setLatitude(String(coords.latitude));
        setCoordinateSystem('WGS-84');
        setLocationSource('automatic');
        setSelectedPlaces([]);
        setLocationMessage('已使用当前位置。');
      },
      (error) =>
        active &&
        !locationOverridden.current &&
        setLocationMessage(describeGeolocationError(error)),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 300000 },
    );
    return () => {
      active = false;
    };
  }, [autoLocate, editing]);

  async function searchPlaces() {
    setPlaceSearchMessage('');
    setPlaces([]);
    try {
      const results = await client.request<FootprintPlaceSearchResult[]>(
        `/footprints/places/search?keywords=${encodeURIComponent(placeKeyword.trim())}`,
      );
      setPlaces(results);
      if (results.length === 0) setPlaceSearchMessage('没有找到地点，请换一个关键词。');
    } catch (error) {
      setPlaceSearchMessage(
        error instanceof ApiError ? error.message : '地点搜索失败，请稍后重试。',
      );
    }
  }

  function updatePlaces(next: FootprintPlaceSearchResult[]) {
    locationOverridden.current = true;
    setSelectedPlaces(next);
    const first = next[0];
    if (first) {
      setLongitude(String(first.longitude));
      setLatitude(String(first.latitude));
      setCoordinateSystem('GCJ-02');
      setLocationSource('searched');
      setLocationMessage(`地图定位：${first.name}`);
    } else {
      setLocationSource('manual');
      setLocationMessage('可继续搜索景点或手动填写坐标。');
    }
  }

  function choosePlace(place: FootprintPlaceSearchResult) {
    if (!selectedPlaces.some((item) => item.poiId === place.poiId))
      updatePlaces([...selectedPlaces, place]);
    setPlaces([]);
    setPlaceKeyword('');
    setPlaceSearchMessage('');
  }

  async function removeSaved(id: string) {
    if (!editing || busy) return;
    setBusy(true);
    setMessage('');
    setRemovedMediaIds((current) => [...current, id]);
    try {
      await client.request(`/footprints/${editing.id}`, {
        method: 'PATCH',
        body: { removeMediaIds: [id] },
      });
      onMediaChanged?.();
    } catch (error) {
      setRemovedMediaIds((current) => current.filter((item) => item !== id));
      setMessage(error instanceof ApiError ? error.message : '移除失败，请重试。');
    } finally {
      setBusy(false);
    }
  }

  function addTag(value: string) {
    const parts = value
      .split(/[,，]/)
      .map((item) => item.trim())
      .filter(Boolean);
    if (!parts.length) return;
    const next = [...tags];
    for (const tag of parts) {
      if (tag.length > 20) {
        setMessage('单个标签最多 20 字。');
        return;
      }
      if (next.includes(tag)) continue;
      if (next.length >= 10) {
        setMessage('最多添加 10 个标签。');
        break;
      }
      next.push(tag);
    }
    setTags(next);
    setTagDraft('');
    setMessage('');
  }
  function removeTag(tag: string) {
    setTags(tags.filter((item) => item !== tag));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    setBusy(true);
    try {
      const body = new FormData();
      body.set('recordedOn', recordedOn);
      body.set('longitude', longitude);
      body.set('latitude', latitude);
      body.set('coordinateSystem', coordinateSystem);
      const normalizedTags = [...tags];
      for (const draft of tagDraft
        .split(/[,，]/)
        .map((item) => item.trim())
        .filter(Boolean)) {
        if (draft.length > 20) {
          setMessage('单个标签最多 20 字。');
          return;
        }
        if (!normalizedTags.includes(draft) && normalizedTags.length < 10)
          normalizedTags.push(draft);
      }
      if (normalizedTags.length > 10 || normalizedTags.some((tag) => tag.length > 20)) {
        setMessage('标签最多 10 个，每个最多 20 字。');
        return;
      }
      body.set('tags', JSON.stringify(normalizedTags));
      body.set(
        'text',
        text.trim() ||
          (files.length === 0 ? (selectedPlace ? `打卡：${selectedPlace.name}` : '到此一游') : ''),
      );
      // 编辑时若没有重新搜索地点，保留原 poiId，避免位置（地点名）丢失。
      const poiId = selectedPlace?.poiId;
      if (poiId) body.set('poiId', poiId);
      let totalBytes = 0;
      for (const item of files) {
        // 图片先压缩再上传（与手账一致）；视频原样上传。
        const uploadFile = item.type.startsWith('image/') ? await compressImageFile(item) : item;
        totalBytes += uploadFile.size;
        body.append('files', uploadFile);
      }
      if (totalBytes > MAX_FOOTPRINT_TOTAL_BYTES) {
        setMessage(
          `附件总大小约 ${formatMb(totalBytes)}，超过上限 ${formatMb(MAX_FOOTPRINT_TOTAL_BYTES)}，请分批上传。`,
        );
        return;
      }
      await saveMemory(client, body, title.trim(), editing, selectedPlaces);
      setMessage(editing ? '足迹已更新。' : '足迹已保存。');
      onSaved?.();
    } catch (error) {
      setMessage(
        error instanceof ApiError || error instanceof ImageCompressError
          ? error.message
          : '保存失败，请稍后重试。',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="memory-editor" aria-label="回忆内容">
      <form id="footprint-entry-form" className="footprint-form" onSubmit={submit}>
        <div className="memory-writing">
          <label>
            标题（可选）
            <input
              className="memory-entry-title-input"
              aria-label="回忆标题（可选）"
              placeholder="给这段回忆起个标题"
              value={title}
              maxLength={120}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label>
            正文（可选）
            <textarea
              aria-label="回忆正文（可选）"
              placeholder="写下旅途中想记住的事……"
              rows={4}
              maxLength={10000}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          </label>
          <div className="footprint-tags-input">
            <div className="footprint-tags-heading">
              <span>标签</span>
            </div>
            <div className="footprint-tag-editor">
              {tags.map((tag) => (
                <span className="footprint-tag-editable" key={tag}>
                  # {tag}
                  <button
                    type="button"
                    aria-label={`删除标签 ${tag}`}
                    onClick={() => removeTag(tag)}
                  >
                    ×
                  </button>
                </span>
              ))}
              <div className="footprint-tag-controls">
                <input
                  aria-label="添加足迹标签"
                  placeholder={tags.length ? '继续添加标签' : '例如：北京、美食'}
                  value={tagDraft}
                  maxLength={20}
                  onChange={(event) => setTagDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ',' || event.key === '，') {
                      event.preventDefault();
                      addTag(tagDraft);
                    }
                  }}
                />
                <button type="button" onClick={() => addTag(tagDraft)}>
                  添加
                </button>
              </div>
            </div>
          </div>
        </div>
        <section className="memory-attachments" aria-label="照片与视频">
          <div className="memory-attachment-heading">
            <h2>照片与视频</h2>
            <small>
              {(editing?.media.length ?? 0) - removedMediaIds.length + files.length} /{' '}
              {MAX_FOOTPRINT_FILES}
            </small>
          </div>{' '}
          {(editing?.media.length ?? 0) > 0 && (
            <div className="footprint-existing-media">
              {editing?.media
                .filter((media) => !removedMediaIds.includes(media.id))
                .map((media) => (
                  <div key={media.id} className="media-edit-tile">
                    <FootprintMediaView client={client} media={media} />
                    <RemoveAttachment
                      name={media.originalName}
                      disabled={busy}
                      onRemove={() => void removeSaved(media.id)}
                    />
                  </div>
                ))}
            </div>
          )}
          <label className="memory-upload">
            <span>＋ 添加照片或视频</span>
            <input
              type="file"
              onClick={(event) => {
                if (!account?.allowMedia()) event.preventDefault();
              }}
              disabled={busy}
              multiple
              accept="image/jpeg,image/png,image/webp,video/mp4,video/webm"
              onChange={(event) => {
                const picked = Array.from(event.target.files ?? []);
                const kept = (editing?.media.length ?? 0) - removedMediaIds.length;
                const room = Math.max(0, MAX_FOOTPRINT_FILES - kept - files.length);
                const accepted = picked.slice(0, room);
                setFiles((current) => [...current, ...accepted]);
                setMessage(
                  picked.length > accepted.length
                    ? `最多 ${MAX_FOOTPRINT_FILES} 个附件，已忽略多余的 ${picked.length - accepted.length} 个。`
                    : '',
                );
                event.target.value = '';
              }}
            />
          </label>
          {files.length > 0 && (
            <div className="footprint-existing-media">
              {files.map((file, index) => (
                <div key={`${file.name}-${file.lastModified}-${index}`} className="media-edit-tile">
                  <LocalPreview file={file} />
                  <RemoveAttachment
                    name={file.name}
                    disabled={busy}
                    onRemove={() => setFiles((current) => current.filter((_, i) => i !== index))}
                  />
                </div>
              ))}
            </div>
          )}
        </section>{' '}
        <label>
          到访日期
          <input
            type="date"
            required
            max={todayInShanghai()}
            value={recordedOn}
            onChange={(event) => setRecordedOn(event.target.value)}
          />
        </label>
        <fieldset className="coordinate-fields">
          <legend>
            位置<small>（必填；搜索并添加景点；可多选）</small>
          </legend>
          <div className="place-search">
            {selectedPlaces.length > 0 && (
              <ul className="selected-memory-places" aria-label="已选景点">
                {selectedPlaces.map((place) => (
                  <li key={place.poiId}>
                    {place.name}
                    <button
                      type="button"
                      aria-label={`移除${place.name}`}
                      onClick={() =>
                        updatePlaces(selectedPlaces.filter((item) => item.poiId !== place.poiId))
                      }
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <input
              type="search"
              aria-label="搜索并添加景点"
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  if (placeKeyword.trim()) void searchPlaces();
                }
              }}
              maxLength={80}
              value={placeKeyword}
              onChange={(event) => setPlaceKeyword(event.target.value)}
              placeholder="例如：故宫博物院"
            />
            <button
              type="button"
              disabled={!placeKeyword.trim()}
              onClick={() => void searchPlaces()}
            >
              搜索地点
            </button>
            {placeSearchMessage && <p role="status">{placeSearchMessage}</p>}
            {places.length > 0 && (
              <ul className="place-results">
                {places.map((place) => (
                  <li key={place.poiId}>
                    <button type="button" onClick={() => choosePlace(place)}>
                      <strong>{place.name}</strong>
                      <span>
                        {[place.provinceName, place.cityName, place.address]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {locationMessage && <p role="status">{locationMessage}</p>}
          <details className="memory-coordinates">
            <summary>手动填写坐标</summary>
            <div>
              <label>
                经度
                <input
                  onInvalid={(event) => {
                    const panel = event.currentTarget.closest('details');
                    if (panel) panel.open = true;
                  }}
                  type="number"
                  required
                  min="-180"
                  max="180"
                  step="any"
                  value={longitude}
                  onChange={(event) => {
                    locationOverridden.current = true;
                    setLocationSource('manual');
                    setSelectedPlaces([]);
                    setCoordinateSystem('WGS-84');
                    setLocationMessage('使用手动填写的位置。');
                    setLongitude(event.target.value);
                  }}
                />
              </label>
              <label>
                纬度
                <input
                  onInvalid={(event) => {
                    const panel = event.currentTarget.closest('details');
                    if (panel) panel.open = true;
                  }}
                  type="number"
                  required
                  min="-90"
                  max="90"
                  step="any"
                  value={latitude}
                  onChange={(event) => {
                    locationOverridden.current = true;
                    setLocationSource('manual');
                    setSelectedPlaces([]);
                    setCoordinateSystem('WGS-84');
                    setLocationMessage('使用手动填写的位置。');
                    setLatitude(event.target.value);
                  }}
                />
              </label>
            </div>
            <small>
              {locationSource === 'searched'
                ? '已记录地图坐标。'
                : locationSource === 'automatic'
                  ? '已记录当前位置（GPS）。'
                  : '手动填写的经纬度按 GPS 原始坐标保存。'}
            </small>
          </details>
        </fieldset>
        {!editing && (
          <div className="footprint-actions">
            {onCancel && (
              <button type="button" className="secondary-button" disabled={busy} onClick={onCancel}>
                取消
              </button>
            )}
            <button type="submit" className="primary-button" disabled={busy}>
              {busy ? '正在保存…' : '保存回忆'}
            </button>
          </div>
        )}
        {message && (
          <p className="footprint-message" role="status">
            {message}
          </p>
        )}
      </form>
    </section>
  );
}
