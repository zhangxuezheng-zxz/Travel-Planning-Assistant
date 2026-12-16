import { useRef, useState, type ReactNode } from 'react';

export default function AssistantSheet({ children }: { children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  const [height, setHeight] = useState<number>();
  const sheet = useRef<HTMLElement>(null);
  const drag = useRef<{ id: number; y: number; start: number; max: number } | null>(null);
  const moved = useRef(false);
  function settle(open: boolean) {
    if (!open) sheet.current?.querySelector<HTMLInputElement>('input:focus')?.blur();
    drag.current = null;
    setHeight(undefined);
    setExpanded(open);
  }
  return (
    <section
      ref={sheet}
      className="explore-chat"
      aria-label="旅行助手对话"
      data-open={expanded}
      data-moving={height !== undefined}
      style={{ height }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          settle(false);
          sheet.current?.querySelector('button')?.focus();
        }
      }}
      onFocusCapture={(e) => {
        if (e.target.tagName === 'INPUT') setExpanded(true);
      }}
    >
      <button
        className="assistant-handle"
        type="button"
        aria-label={expanded ? '收起旅行助手' : '展开旅行助手'}
        aria-expanded={expanded}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0 || !sheet.current) return;
          const box = sheet.current.getBoundingClientRect();
          moved.current = false;
          drag.current = { id: e.pointerId, y: e.clientY, start: box.height, max: box.bottom };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const p = drag.current;
          if (!p || p.id !== e.pointerId) return;
          const delta = p.y - e.clientY;
          if (Math.abs(delta) > 5) moved.current = true;
          if (moved.current) setHeight(Math.max(118, Math.min(p.max, p.start + delta)));
        }}
        onPointerUp={(e) => {
          const p = drag.current;
          if (!p || p.id !== e.pointerId) return;
          const delta = p.y - e.clientY;
          if (Math.abs(delta) > 5) moved.current = true;
          settle(Math.abs(delta) > 32 ? delta > 0 : expanded);
        }}
        onLostPointerCapture={() => {
          if (drag.current) settle(expanded);
        }}
        onClick={(e) => {
          if (!moved.current || e.detail === 0) settle(!expanded);
          moved.current = false;
        }}
      >
        <span aria-hidden="true" className="assistant-grip" />
        <span className="assistant-gem" aria-hidden="true">
          ✦
        </span>
        问问旅行助手
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <path d="m6 15 6-6 6 6" />
        </svg>
      </button>
      <div className="assistant-content" onClickCapture={() => setExpanded(true)}>
        {children}
      </div>
    </section>
  );
}
