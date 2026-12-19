export function locateDevice(
  success: PositionCallback,
  failure: PositionErrorCallback,
  options?: PositionOptions,
) {
  if (!navigator.geolocation) {
    failure({
      code: 1,
      message: '位置权限已关闭',
      PERMISSION_DENIED: 1,
      POSITION_UNAVAILABLE: 2,
      TIMEOUT: 3,
    });
    return;
  }
  navigator.geolocation.getCurrentPosition(success, failure, options);
}
export function preferredFont() {
  const raw = localStorage.getItem('wander-font-size');
  const old: Record<string, number> = { small: 14, medium: 15, large: 17 };
  return Math.min(24, Math.max(12, old[raw ?? 'medium'] || Number(raw) || 15));
}
