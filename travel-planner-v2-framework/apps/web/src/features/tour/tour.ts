export type Stage = 'intro' | 'trip';

// 两段互不依赖。未完成的引导（例如中途刷新）不算已经看过。
export function tourKey(userId: string, stage: Stage) {
  return 'travel:tour:' + userId + ':' + stage;
}

export function needsTour(userId: string, stage: Stage) {
  try {
    return localStorage.getItem(tourKey(userId, stage)) !== 'seen';
  } catch {
    return true;
  }
}

export function rememberTour(userId: string, stage: Stage, seen = true) {
  try {
    const key = tourKey(userId, stage);
    if (seen) localStorage.setItem(key, 'seen');
    else localStorage.removeItem(key);
  } catch {
    // 隐私模式下仍然保留当前登录会话内的进度。
  }
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function placeTip(frame: Box, card: Box, anchor?: Box, preferSide = false) {
  const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));
  const { width: w, height: h } = card;
  const { width, height } = frame;
  if (!anchor) return { x: (width - w) / 2, y: (height - h) / 2, side: 'none', arrow: 0 };
  const cx = anchor.x + anchor.width / 2;
  const cy = anchor.y + anchor.height / 2;
  const gap = height < 650 ? 14 : 20;
  const above = anchor.y;
  const below = height - anchor.y - anchor.height;
  const left = anchor.x;
  const right = width - anchor.x - anchor.width;
  const horizontal =
    (preferSide || Math.max(above, below) < h + gap + 6) && Math.max(left, right) >= w + gap + 6;
  if (horizontal) {
    const y = clamp(cy - h / 2, 8, height - h - 8);
    const x = left > right ? left - gap - w : width - right + gap;
    return { x, y, side: left > right ? 'left' : 'right', arrow: clamp(cy - y, 22, h - 22) };
  }
  const x = clamp(cx - w / 2, 12, width - w - 12);
  const y = clamp(above > below ? above - gap - h : height - below + gap, 8, height - h - 8);
  return { x, y, side: above > below ? 'above' : 'below', arrow: clamp(cx - x, 22, w - 22) };
}
