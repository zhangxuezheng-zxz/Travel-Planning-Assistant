import type { LoginResponse, PublicUser } from '@travel/shared';

export type Stage = 'intro' | 'trip';

export type AppSession = LoginResponse & { firstLogin?: boolean };

// 注册成功会直接登录。普通登录不根据设备上的历史记录推断账号是否为新用户。
export function startSession(result: LoginResponse, source: 'register' | 'login'): AppSession {
  return { ...result, firstLogin: source === 'register' };
}

// 只允许同一注册会话在填写偏好时刷新续填。进入主界面后刷新不重启引导。
export function resumeSession(saved: AppSession, user: PublicUser): AppSession {
  const firstLogin =
    saved.firstLogin === true && saved.user?.id === user.id && user.onboardingCompleted === false;
  return { ...saved, user, firstLogin };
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
