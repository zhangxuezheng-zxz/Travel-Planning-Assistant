import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { placeTip, type Box } from './tour';
import './tour.css';

interface Props {
  step: number;
  title: string;
  text: string;
  target: string;
  secondary?: string;
  actions?: string;
  currentAction?: string;
  onMissing?: (missing: boolean) => void;
  nextLabel?: string;
  extra?: { label: string; run: () => void };
  onNext: () => void;
  onBack?: () => void;
  onSkip: () => void;
  onPress?: (control: HTMLElement) => void;
  onSlide?: (up: boolean, control: HTMLElement) => void;
}

type Hit = { element: HTMLElement; box: Box; label: string };
interface Layout {
  holes: Box[];
  hits: Hit[];
  tip: ReturnType<typeof placeTip>;
}

// 日期、每日卡片和工具栏都可能只显示一部分，点击区域也要跟随实际可见边界。
function bounds(el: HTMLElement, frame: DOMRect, pad = 0): Box | null {
  const rect = el.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  let { left, right, top, bottom } = rect;
  for (let p = el.parentElement; p && !p.classList.contains('app-shell'); p = p.parentElement) {
    const style = getComputedStyle(p);
    const r = p.getBoundingClientRect();
    if (style.overflowX !== 'visible') {
      left = Math.max(left, r.left);
      right = Math.min(right, r.right);
    }
    if (style.overflowY !== 'visible') {
      top = Math.max(top, r.top);
      bottom = Math.min(bottom, r.bottom);
    }
  }
  if (bottom - top < 6 || right - left < 6) return null;
  const x = Math.max(pad ? 3 : 0, left - frame.left - pad);
  const y = Math.max(pad ? 3 : 0, top - frame.top - pad);
  return {
    x,
    y,
    width: Math.min(frame.width - (pad ? 3 : 0), right - frame.left + pad) - x,
    height: Math.min(frame.height - (pad ? 3 : 0), bottom - frame.top + pad) - y,
  };
}

export default function TourOverlay(props: Props) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => setHost(document.querySelector('.app-shell')), []);
  return host ? createPortal(<Overlay {...props} host={host} />, host) : null;
}

function Overlay({
  host,
  step,
  title,
  text,
  target,
  secondary,
  actions,
  currentAction,
  onMissing,
  onNext,
  nextLabel,
  extra,
  onBack,
  onSkip,
  onPress,
  onSlide,
}: Props & { host: HTMLElement }) {
  const layer = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLElement>(null);
  const advance = useRef<HTMLButtonElement>(null);
  const [layout, setLayout] = useState<Layout>();
  const slide = useRef<number | null>(null);
  const moved = useRef(false);
  useLayoutEffect(() => {
    const active = document.activeElement;
    const siblings = Array.from(
      host.querySelectorAll<HTMLElement>(':scope > .app-main, :scope > .bottom-nav'),
    );
    siblings.forEach((el) => (el.inert = true));
    return () => {
      siblings.forEach((el) => (el.inert = false));
      if (active instanceof HTMLElement && active.isConnected)
        active.focus({ preventScroll: true });
    };
  }, [host]);
  useLayoutEffect(() => {
    advance.current?.focus({ preventScroll: true });
  }, [title, step, !!layout]);
  useLayoutEffect(() => {
    const main = host.querySelector<HTMLElement>('.app-main')!;
    const root = layer.current!,
      card = tip.current!;
    let frameId = 0;
    let scrolled = false;
    let previous = '';
    let watched: HTMLElement | null = null;
    let missingTimer: number | undefined;
    let lastHits: Hit[] = [];
    const schedule = () => {
      if (!frameId) frameId = requestAnimationFrame(measure);
    };
    const resize = new ResizeObserver(schedule);
    function measure() {
      frameId = 0;
      const frame = root.getBoundingClientRect();
      let element = main.querySelector<HTMLElement>(target);
      if (onMissing) {
        const dates = main.querySelector('.trip-map-dates')?.getBoundingClientRect();
        const sheet = main.querySelector('.trip-detail-agenda')?.getBoundingClientRect();
        element =
          Array.from(main.querySelectorAll<HTMLElement>(target)).find((node) => {
            const r = node.getBoundingClientRect();
            return (
              r.width > 0 &&
              r.top >= (dates?.bottom ?? frame.top) &&
              r.bottom <= (sheet?.top ?? frame.bottom) &&
              r.left >= frame.left &&
              r.right <= frame.right
            );
          }) ?? null;
        if (!element) {
          if (!missingTimer) missingTimer = window.setTimeout(() => onMissing(true), 1800);
          setLayout(undefined);
          return;
        }
        clearTimeout(missingTimer);
        missingTimer = undefined;
      }
      if (element !== watched) {
        if (watched) resize.unobserve(watched);
        if (element) resize.observe(element);
        watched = element;
      }
      if (element && !scrolled && element.dataset.tour === 'help') {
        element.scrollIntoView({ block: 'center', behavior: 'instant' });
        scrolled = true;
      }
      const holes: Box[] = [];
      for (const node of [element, secondary ? main.querySelector<HTMLElement>(secondary) : null]) {
        const box = node && bounds(node, frame, 5);
        if (box) holes.push(box);
      }
      const hits: Hit[] = [];
      if (actions)
        for (const node of main.querySelectorAll<HTMLElement>(actions)) {
          const box = bounds(node, frame);
          if (!box || node.matches(':disabled') || (onMissing && node !== element)) continue;
          hits.push({
            element: node,
            box,
            label: node.getAttribute('aria-label') || node.innerText.trim() || title,
          });
        }
      // 工具栏贴着右侧，提示卡紧靠其左侧。其余步骤沿用全宽卡片。
      const rail = target === '.trip-tools-rail' && holes[0];
      const maxWidth = rail && rail.x > 190 ? rail.x - 32 : frame.width - 28;
      card.style.width = Math.min(306, maxWidth) + 'px';
      const box = card.getBoundingClientRect();
      const position = placeTip(frame, box, holes[0], !!rail);
      if (
        holes[1] &&
        holes[1].y < position.y + box.height &&
        holes[1].y + holes[1].height > position.y
      ) {
        // 横屏时将提示移到日期栏左边，竖屏空间不足时只突出当前操作。
        if (holes[1].x > box.width + 24) {
          position.x = 10;
          position.arrow = Math.min(box.width - 23, holes[0].width / 2);
        } else holes.pop();
      }
      const signature = JSON.stringify([holes, position, hits.map((hit) => [hit.box, hit.label])]);
      if (previous === signature && hits.every((hit, i) => lastHits[i]?.element === hit.element))
        return;
      previous = signature;
      lastHits = hits;
      setLayout({ holes, hits, tip: position });
    }
    // 覆盖懒加载、地图异步添加标记、抽屉动画和旋转屏幕。
    const changes = new MutationObserver(() => {
      if (watched?.isConnected) schedule();
      else measure();
    });
    changes.observe(main, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style', 'class', 'open'],
    });
    resize.observe(root);
    resize.observe(card);
    main.addEventListener('scroll', schedule, true);
    main.addEventListener('transitionend', schedule, true);
    measure();
    return () => {
      clearTimeout(missingTimer);
      changes.disconnect();
      resize.disconnect();
      cancelAnimationFrame(frameId);
      main.removeEventListener('scroll', schedule, true);
      main.removeEventListener('transitionend', schedule, true);
    };
  }, [host, step, target, secondary, actions, title, text, onMissing]);
  const pos = layout?.tip;
  return (
    <div
      ref={layer}
      className="tour-layer"
      data-step={step}
      data-dual={!!secondary}
      role="dialog"
      aria-modal="true"
      aria-labelledby="tour-title"
      aria-describedby="tour-description"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onSkip();
        }
        if (e.key === 'Tab') {
          const items = Array.from(e.currentTarget.querySelectorAll('button'));
          const first = items[0],
            last = items[items.length - 1];
          if (e.shiftKey && e.target === first) {
            e.preventDefault();
            last.focus();
          }
          if (!e.shiftKey && e.target === last) {
            e.preventDefault();
            first.focus();
          }
        }
      }}
    >
      <svg className="tour-mask" width="100%" height="100%" aria-hidden="true">
        <defs>
          <mask id="tour-cutouts">
            <rect width="100%" height="100%" fill="white" />
            {layout?.holes.map((b, i) => (
              <rect key={i} {...b} rx="14" fill="black" />
            ))}
          </mask>
        </defs>
        <rect width="100%" height="100%" fill="rgba(12,30,40,.56)" mask="url(#tour-cutouts)" />
        {layout?.holes.map((b, i) => (
          <rect key={i} {...b} rx="14" stroke="#98f5d9" strokeWidth="2" fill="none" />
        ))}
      </svg>
      {layout?.hits.map(({ element, box, label }, i) => (
        <button
          type="button"
          key={i}
          className="tour-hit"
          aria-label={label}
          aria-pressed={element.dataset.tourTool ? currentAction === label : undefined}
          style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
          onPointerDown={(e) => {
            moved.current = false;
            if (onSlide) {
              slide.current = e.clientY;
              e.currentTarget.setPointerCapture(e.pointerId);
            }
          }}
          onPointerCancel={() => {
            slide.current = null;
          }}
          onPointerUp={(e) => {
            if (slide.current === null) return;
            const delta = slide.current - e.clientY;
            slide.current = null;
            if (Math.abs(delta) > 18) {
              moved.current = true;
              onSlide?.(delta > 0, element);
            }
          }}
          onClick={(e) => {
            if (!e.detail || !moved.current) onPress?.(element);
          }}
        />
      ))}
      <section
        ref={tip}
        className="tour-tip"
        data-side={pos?.side}
        style={
          {
            left: pos?.x,
            top: pos?.y,
            '--tip-arrow': pos?.arrow + 'px',
            visibility: pos ? 'visible' : 'hidden',
          } as CSSProperties
        }
      >
        <div className="tour-top">
          <span className="tour-meter" aria-hidden="true">
            {[1, 2, 3, 4, 5].map((n) => (
              <i key={n} data-active={n <= step} />
            ))}
          </span>
          <span>{step} / 5</span>
          <button type="button" onClick={onSkip}>
            跳过
          </button>
        </div>
        <div key={title} aria-live="polite">
          <h2 id="tour-title">{title}</h2>
          <p id="tour-description">{text}</p>
        </div>
        {extra && (
          <button type="button" className="tour-extra" onClick={extra.run}>
            {extra.label}
          </button>
        )}
        <div className="tour-bottom">
          {onBack && (
            <button type="button" onClick={onBack}>
              上一步
            </button>
          )}
          <button type="button" ref={advance} className="tour-next" onClick={onNext}>
            {nextLabel ?? '下一步 →'}
          </button>
        </div>
      </section>
    </div>
  );
}
