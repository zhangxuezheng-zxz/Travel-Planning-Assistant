import type { Cover } from './trip-photos';
import type { Trip } from '@travel/shared';
import { dateRange } from '../../data/planner';
import { packingAttention } from './packing-reminder';
import TripSwipeActions, { TripOrderNumber, TripSwipeButton } from './TripSwipeActions';

function dateLabel(start: string | null, end: string | null) {
  function parts(value: string) {
    const [year, month, day] = value.split('-').map(Number);
    return { year, month, day, label: `${month}月${day}日` };
  }
  if (!start) return end ? `${parts(end).label}返程` : '日期待定';
  const a = parts(start);
  if (!end) return `${a.label}出发`;
  if (start === end) return a.label;
  const b = parts(end);
  if (a.year !== b.year) return `${a.year}年${a.label}–${b.year}年${b.label}`;
  if (a.month !== b.month) return `${a.label}–${b.label}`;
  return `${a.month}月${a.day}–${b.day}日`;
}

interface Props {
  trip: Trip;
  photo?: Cover;
  onPhotoError(src: string): void;
  number: number;
  city?: string;
  names: ReadonlyMap<string, string>;
  disabled: boolean;
  confirming: boolean;
  deleting: boolean;
  deleteError: string;
  completed: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onComplete(complete: boolean): void;
  onMove(position: 'top' | 'bottom'): void;
  onReorder(target: string): void;
  onView(): void;
  onEdit(): void;
  onDelete(): void;
  onCancel(): void;
  onConfirm(): void;
}

export default function TripListRow({
  trip,
  number,
  photo,
  onPhotoError,
  city,
  names,
  disabled,
  confirming,
  deleting,
  deleteError,
  completed,
  canMoveUp,
  canMoveDown,
  onComplete,
  onMove,
  onReorder,
  onView,
  onEdit,
  onDelete,
  onCancel,
  onConfirm,
}: Props) {
  const { startDate, endDate, selectedPlaceIds } = trip.planningInput;
  const days = dateRange(startDate ?? '', endDate ?? '').length;
  const destination = city?.replace(/市$/, '');
  const custom = trip.title.trim();
  const title =
    custom && custom !== '我的旅行'
      ? custom
      : `${destination ?? ''}${days ? ` ${days} 日游` : '之旅'}`.trim();
  const ids = new Set([
    ...trip.days.flatMap((day) => day.items.map((item) => item.placeId)),
    ...selectedPlaceIds,
  ]);
  const activities = new Map(trip.activities?.map((item) => [item.poiId, item.placeName]));
  const preview = [
    ...new Set([...Array.from(ids, (id) => names.get(id)), ...activities.values()].filter(Boolean)),
  ]
    .slice(0, 3)
    .join('、');
  const metadata = [
    dateLabel(startDate, endDate),
    destination && !title.includes(destination) && destination,
    days && `${days}天`,
    `${ids.size + activities.size}个景点`,
  ]
    .filter(Boolean)
    .join(' · ');
  const draft = trip.status === 'draft';
  const pending = packingAttention(trip);
  return (
    <article
      className="journey-row"
      data-completed={completed}
      data-trip-sort-item={!completed && !disabled ? trip.id : undefined}
    >
      <TripSwipeActions
        label={title}
        disabled={disabled}
        onReorder={completed ? undefined : onReorder}
        actions={
          <>
            <TripSwipeButton
              action="complete"
              label={`${completed ? '取消完成' : '完成'}${title}`}
              pressed={completed}
              disabled={draft}
              onClick={() => onComplete(!completed)}
            />
            <TripSwipeButton
              action="top"
              label={`置顶${title}`}
              disabled={!canMoveUp}
              onClick={() => onMove('top')}
            />
            <TripSwipeButton
              action="bottom"
              label={`置底${title}`}
              disabled={!canMoveDown}
              onClick={() => onMove('bottom')}
            />
            <TripSwipeButton action="delete" label={`删除${title}`} onClick={onDelete} />
          </>
        }
      >
        <button
          className="journey-body"
          disabled={disabled}
          aria-label={`${draft ? '继续填写' : '查看行程'}${title}${completed ? '，已完成' : ''}${pending > 0 ? `，还有${pending}件行李未装好` : ''}`}
          onClick={draft ? onEdit : onView}
        >
          <span className="trip-scene">
            <TripOrderNumber number={number} completed={completed} />
            {photo ? (
              <img
                className="journey-thumb"
                src={photo.src}
                referrerPolicy="no-referrer"
                onError={() => onPhotoError(photo.src)}
                alt=""
                loading="lazy"
                decoding="async"
              />
            ) : (
              <span className="journey-thumb" aria-hidden="true" />
            )}
            {photo?.landmark && (
              <span className="scene-place">
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                >
                  <path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" />
                  <circle cx="12" cy="10" r="2.8" />
                </svg>
                {photo.landmark}
              </span>
            )}
          </span>

          <span className="journey-text">
            <span className="journey-title">
              <span className="journey-name">{title}</span>
              {pending > 0 && (
                <span
                  className="journey-packing-dot"
                  role="img"
                  aria-label={`${pending}件行李未装好`}
                  title={`还有${pending}件行李未装好`}
                />
              )}
              {draft && <small>草稿</small>}
            </span>
            <span className="journey-meta">{metadata}</span>
            {pending > 0 && (
              <span className="journey-packing-note">还有 {pending} 件行李未装好</span>
            )}
            {preview && <span className="journey-preview">{preview}</span>}
          </span>
        </button>
      </TripSwipeActions>
      {confirming && (
        <section
          className="journey-confirm"
          aria-label={`删除${title}`}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !deleting) onCancel();
          }}
        >
          <div>
            <p>确定删除这份行程？</p>
            <small>删除后无法恢复。</small>
          </div>
          <div className="journey-confirm-actions">
            <button type="button" autoFocus disabled={deleting} onClick={onCancel}>
              取消
            </button>
            <button
              type="button"
              className="journey-confirm-delete"
              disabled={deleting}
              onClick={onConfirm}
            >
              {deleting ? '正在删除…' : '确认删除行程'}
            </button>
          </div>
          {deleteError && (
            <p className="journey-confirm-error" role="alert">
              {deleteError}
            </p>
          )}
        </section>
      )}
    </article>
  );
}
