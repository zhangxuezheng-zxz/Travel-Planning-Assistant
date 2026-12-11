import { useEffect, useId, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import './trip-swipe-actions.css';

const icons = {
  complete: 'M8 12l2.5 2.5L16 9m5 3a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  top: 'M5 4h14m-7 16V8m-5 5 5-5 5 5',
  bottom: 'M5 20h14M12 4v12m-5-5 5 5 5-5',
  delete: 'M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5',
  chevron: 'm14 7-5 5 5 5',
};

function SwipeIcon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={icons[name]} />
    </svg>
  );
}

export function TripOrderNumber({ number, completed }: { number: number; completed: boolean }) {
  return (
    <span className="trip-order-number" data-completed={completed} aria-hidden="true">
      {number}
    </span>
  );
}

export function TripSwipeButton({
  action,
  label,
  disabled,
  pressed,
  onClick,
}: {
  action: 'complete' | 'top' | 'bottom' | 'delete';
  label: string;
  disabled?: boolean;
  pressed?: boolean;
  onClick(): void;
}) {
  return (
    <button
      type="button"
      className={`trip-swipe-${action}`}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
    >
      <SwipeIcon name={action} />
    </button>
  );
}

interface Gesture {
  id: number;
  x: number;
  y: number;
  mode: 'pending' | 'swipe' | 'reorder';
  timer?: number;
  scrollFrame?: number;
  row?: HTMLElement;
  target?: HTMLElement;
  touchCleanup?: () => void;
  move?: (y: number) => void;
}

function clearGesture(gesture: Gesture) {
  window.clearTimeout(gesture.timer);
  if (gesture.scrollFrame !== undefined) window.cancelAnimationFrame(gesture.scrollFrame);
  gesture.touchCleanup?.();
  gesture.row?.removeAttribute('data-sort-dragging');
  gesture.row?.style.removeProperty('--trip-sort-offset');
  gesture.target?.removeAttribute('data-sort-drop');
}

function scrollContainer(row: HTMLElement) {
  for (let parent = row.parentElement; parent; parent = parent.parentElement) {
    if (
      parent.scrollHeight > parent.clientHeight &&
      /^(auto|scroll)$/.test(getComputedStyle(parent).overflowY)
    ) {
      return parent;
    }
  }
  return document.scrollingElement;
}

export default function TripSwipeActions({
  label,
  children,
  actions,
  disabled = false,
  onReorder,
}: {
  label: string;
  children: ReactNode;
  actions: ReactNode;
  disabled?: boolean;
  onReorder?: (targetId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [drag, setDrag] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const tray = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);
  const actionsId = useId();

  useEffect(
    () => () => {
      if (gesture.current) clearGesture(gesture.current);
    },
    [],
  );

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: globalThis.PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);

  const expanded = open && !disabled;

  function finishReorder(start: Gesture, drop: boolean) {
    const targetId = start.target?.dataset.tripSortItem;
    gesture.current = null;
    clearGesture(start);
    if (drop && targetId) onReorder?.(targetId);
  }

  function startReorder(start: Gesture, row: HTMLElement, content: HTMLDivElement, touch: boolean) {
    const list = row.parentElement;
    if (!list?.hasAttribute('data-trip-sort-list')) return;
    const rows = Array.from(list.querySelectorAll<HTMLElement>(':scope > [data-trip-sort-item]'));
    if (rows.length < 2) return;
    const bounds = row.getBoundingClientRect();
    const center = (bounds.top + bounds.bottom) / 2;
    const pointerOffset = start.y - center;
    const source = rows.indexOf(row);
    const scroller = scrollContainer(row);
    start.mode = 'reorder';
    start.row = row;
    row.dataset.sortDragging = '';
    suppressClick.current = true;
    setOpen(false);
    function position(y: number) {
      const newCenter = y - pointerOffset;
      const sourceCenter = row.getBoundingClientRect().top + bounds.height / 2;
      const offset = newCenter - sourceCenter;
      row.style.setProperty('--trip-sort-offset', `${offset}px`);
      let target = source;
      const direction = offset < 0 ? -1 : 1;
      for (let index = source + direction; index >= 0 && index < rows.length; index += direction) {
        const bounds = rows[index]!.getBoundingClientRect();
        if ((newCenter - (bounds.top + bounds.bottom) / 2) * direction < 0) break;
        target = index;
      }
      start.target?.removeAttribute('data-sort-drop');
      start.target = target === source ? undefined : rows[target];
      if (start.target) start.target.dataset.sortDrop = direction === -1 ? 'before' : 'after';
    }
    let pointerY = start.y;
    function scrollAtEdge() {
      if (!scroller) return;
      const viewport = scroller === document.scrollingElement;
      const rect = viewport ? null : scroller.getBoundingClientRect();
      const top = Math.max(0, rect?.top ?? 0);
      const bottom = Math.min(window.innerHeight, rect?.bottom ?? window.innerHeight);
      const edge = Math.min(48, (bottom - top) / 4);
      const distance =
        pointerY < top + edge ? pointerY - top - edge : Math.max(0, pointerY - bottom + edge);
      const previous = scroller.scrollTop;
      scroller.scrollTop += Math.max(-12, Math.min(12, distance / 3));
      if (scroller.scrollTop !== previous) position(pointerY);
      start.scrollFrame = window.requestAnimationFrame(scrollAtEdge);
    }
    start.move = (y) => {
      pointerY = y;
      position(y);
      start.scrollFrame ??= window.requestAnimationFrame(scrollAtEdge);
    };
    if (!touch) {
      content.setPointerCapture(start.id);
      return;
    }
    // Native scrolling remains enabled until the hold activates.
    const move = (event: TouchEvent) => {
      if (event.touches.length !== 1) return finishReorder(start, false);
      event.preventDefault();
      start.move?.(event.touches[0]!.clientY);
    };
    const end = (event: TouchEvent) => finishReorder(start, event.type === 'touchend');
    document.addEventListener('touchmove', move, { passive: false });
    document.addEventListener('touchend', end);
    document.addEventListener('touchcancel', end);
    start.touchCleanup = () => {
      document.removeEventListener('touchmove', move);
      document.removeEventListener('touchend', end);
      document.removeEventListener('touchcancel', end);
    };
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (
      disabled ||
      !event.isPrimary ||
      event.button !== 0 ||
      (event.target as Element).closest('.trip-swipe-toggle')
    )
      return;
    suppressClick.current = false;
    const content = event.currentTarget;
    if (gesture.current) clearGesture(gesture.current);
    const start: Gesture = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      mode: 'pending',
    };
    gesture.current = start;
    const row = content.closest<HTMLElement>('[data-trip-sort-item]');
    if (onReorder && row) {
      const touch = event.pointerType === 'touch';
      start.timer = window.setTimeout(() => startReorder(start, row, content, touch), 380);
    }
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const start = gesture.current;
    if (!start || start.id !== event.pointerId) return;
    if (start.mode === 'reorder') {
      if (!start.touchCleanup) start.move?.(event.clientY);
      return;
    }
    const delta = event.clientX - start.x;
    if (start.mode === 'pending') {
      const vertical = Math.abs(event.clientY - start.y);
      if (Math.max(vertical, Math.abs(delta)) < 10) return;
      window.clearTimeout(start.timer);
      if (vertical >= Math.abs(delta)) {
        gesture.current = null;
        return;
      }
      start.mode = 'swipe';
      suppressClick.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    const width = tray.current?.offsetWidth ?? 0;
    setDrag(Math.min(0, Math.max(-width, (expanded ? -width : 0) + delta)));
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    const start = gesture.current;
    if (!start || start.id !== event.pointerId) return;
    if (start.mode === 'reorder') {
      if (!start.touchCleanup) finishReorder(start, event.type === 'pointerup');
      return;
    }
    gesture.current = null;
    clearGesture(start);
    setDrag(null);
    if (start.mode !== 'swipe' || event.type !== 'pointerup') return;
    const delta = event.clientX - start.x;
    if (delta < -32) setOpen(true);
    else if (delta > 32) setOpen(false);
  }

  return (
    <div
      className="trip-swipe"
      ref={root}
      data-open={expanded}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && expanded) {
          event.stopPropagation();
          setOpen(false);
          toggle.current?.focus();
        }
      }}
    >
      <div
        className="trip-swipe-content"
        style={
          drag === null ? undefined : { transform: `translateX(${drag}px)`, transition: 'none' }
        }
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finish}
        onPointerCancel={finish}
        onPointerLeave={(event) => {
          if (gesture.current?.mode === 'pending') finish(event);
        }}
        onContextMenu={(event) => {
          if (gesture.current?.mode === 'reorder') event.preventDefault();
        }}
        onLostPointerCapture={(event) => {
          if (event.target === event.currentTarget) finish(event);
        }}
        onClickCapture={(event) => {
          if (!suppressClick.current || event.detail === 0) return;
          suppressClick.current = false;
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        {children}
        <button
          type="button"
          className="trip-swipe-toggle"
          ref={toggle}
          disabled={disabled}
          aria-label={`${expanded ? '收起' : '展开'}${label}的操作`}
          aria-expanded={expanded}
          aria-controls={actionsId}
          onPointerDown={() => {
            suppressClick.current = false;
          }}
          onClick={() => setOpen((value) => !value)}
        >
          <SwipeIcon name="chevron" />
        </button>
      </div>
      <div
        id={actionsId}
        ref={tray}
        className="trip-swipe-actions"
        role="group"
        aria-label={`${label}的操作`}
        inert={!expanded}
        onClick={(event) => {
          if (!(event.target as Element).closest('button')) return;
          if (event.detail === 0) toggle.current?.focus();
          setOpen(false);
        }}
      >
        {actions}
      </div>
    </div>
  );
}
