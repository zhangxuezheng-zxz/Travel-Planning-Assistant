import type { FootprintEntry, FootprintPlaceSearchResult } from '@travel/shared';
import { ApiError, type ApiClient } from '../../lib/api-client';

// Older servers only store text. Keep a readable first line, with an invisible
// separator so an ordinary first line written by the user stays ordinary text.
const titlePrefix = '\u2063回忆标题：';

const placesPrefix = '\u2063回忆景点：';

export function readMemoryTitle(entry: FootprintEntry): FootprintEntry {
  let result = entry;
  if (!result.title && result.text?.startsWith(titlePrefix)) {
    const [heading, ...lines] = result.text.split('\n');
    result = {
      ...result,
      title: heading.slice(titlePrefix.length),
      text: lines.join('\n') || null,
    };
  }
  if (!result.text?.startsWith(placesPrefix)) return result;
  const [header, ...lines] = result.text.split('\n');
  try {
    const places = JSON.parse(header.slice(placesPrefix.length));
    if (
      Array.isArray(places) &&
      places.length &&
      places.every(
        (p) =>
          p &&
          typeof p.poiId === 'string' &&
          typeof p.name === 'string' &&
          Number.isFinite(p.longitude) &&
          Number.isFinite(p.latitude) &&
          [p.cityName, p.provinceName].every((v) => v == null || typeof v === 'string'),
      )
    ) {
      return { ...result, places, text: lines.join('\n') || null };
    }
  } catch {
    /* Preserve ordinary text when the header cannot be read. */
  }
  return result;
}

export async function saveMemory(
  client: ApiClient,
  body: FormData,
  title: string,
  editing: FootprintEntry | null,
  places: FootprintPlaceSearchResult[] = [],
) {
  if (places.length > 1) {
    const text = `${placesPrefix}${JSON.stringify(places)}\n${body.get('text') ?? ''}`;
    if (text.length > 10000)
      throw new ApiError(
        400,
        'VALIDATION_ERROR',
        '当前接口的景点和正文合计超过长度上限，请缩短后再保存。',
      );
    body.set('text', text);
  }
  const path = editing ? `/footprints/${editing.id}` : '/footprints';
  const method = editing ? 'PATCH' : 'POST';
  if (title || editing?.title) body.set('title', title);
  try {
    await client.request(path, { method, body });
  } catch (error) {
    if (!(
      error instanceof ApiError &&
      error.status === 400 &&
      error.message.includes('包含未支持的足迹字段') &&
      body.has('title')
    ))
      throw error;
    body.delete('title');
    if (title) {
      const text = `${titlePrefix}${title}\n${body.get('text') ?? ''}`;
      if (text.length > 10000)
        throw new ApiError(
          400,
          'VALIDATION_ERROR',
          '当前接口的标题和正文合计超过长度上限，请缩短后再保存。',
        );
      body.set('text', text);
    }
    await client.request(path, { method, body });
  }
}
