import { useEffect, useRef, useState } from 'react';
import type { Trip } from '@travel/shared';
import { dateRange } from '../../data/planner';
import { packingAttention } from './packing-reminder';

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
  city?: string;
  names: ReadonlyMap<string, string>;
  disabled: boolean;
  confirming: boolean;
  deleting: boolean;
  onView(): void;
  onEdit(): void;
  onDelete(): void;
  onCancel(): void;
  onConfirm(): void;
}

export default function TripListRow({
  trip,
  city,
  names,
  disabled,
  confirming,
  deleting,
  onView,
  onEdit,
  onDelete,
  onCancel,
  onConfirm,
}: Props) {
  const [menu, setMenu] = useState(false);
  const actions = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!menu) return;
    const dismiss = (e: PointerEvent) => {
      if (!actions.current?.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [menu]);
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
    <article className="journey-row">
      <button
        className="journey-body"
        disabled={disabled}
        aria-label={`${draft ? '继续填写' : '查看行程'}${title}${pending > 0 ? `，还有${pending}件行李未装好` : ''}`}
        onClick={draft ? onEdit : onView}
      >
        <span className="journey-title">
          {title}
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
        {pending > 0 && <span className="journey-packing-note">还有 {pending} 件行李未装好</span>}
        {preview && <span className="journey-preview">{preview}</span>}
      </button>
      <div
        className="journey-actions"
        ref={actions}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setMenu(false);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            setMenu(false);
            trigger.current?.focus();
          }
        }}
      >
        <button disabled={disabled} aria-label={`编辑行程${title}`} onClick={onEdit}>
          编辑
        </button>
        <button
          ref={trigger}
          disabled={disabled}
          aria-label={`${title}的更多操作`}
          aria-expanded={menu}
          onClick={() => setMenu(!menu)}
        >
          •••
        </button>
        {menu && (
          <div className="journey-menu">
            <button
              onClick={() => {
                setMenu(false);
                onDelete();
              }}
            >
              删除行程
            </button>
          </div>
        )}
      </div>
      {confirming && (
        <section className="journey-confirm" aria-label={`删除${title}`}>
          <p>删除“{title}”？行程安排将无法恢复。</p>
          <button autoFocus disabled={deleting} onClick={onCancel}>
            取消
          </button>
          <button className="workspace-danger" disabled={deleting} onClick={onConfirm}>
            {deleting ? '正在删除…' : '确认删除行程'}
          </button>
        </section>
      )}
    </article>
  );
}
