export type Capability = 'location' | 'media';
export function permission(kind: Capability) {
  return localStorage.getItem(`wander-allow-${kind}`);
}
export function setPermission(kind: Capability, allowed: boolean) {
  localStorage.setItem(`wander-allow-${kind}`, allowed ? 'yes' : 'no');
}
export function allowMedia() {
  if (permission('media') === 'no') {
    window.alert('请先在「我的 → 授权与隐私」开启照片与视频。');
    return false;
  }
  if (permission('media') === 'yes') return true;
  const ok = window.confirm('允许随心行使用你选中的照片和视频来制作回忆录吗？可在「我的」中关闭。');
  setPermission('media', ok);
  return ok;
}
export function locateDevice(
  success: PositionCallback,
  failure: PositionErrorCallback,
  options?: PositionOptions,
) {
  if (permission('location') === 'no' || !navigator.geolocation) {
    failure({
      code: 1,
      message: '位置权限已关闭',
      PERMISSION_DENIED: 1,
      POSITION_UNAVAILABLE: 2,
      TIMEOUT: 3,
    });
    return;
  }
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      if (permission('location') === 'no') return;
      setPermission('location', true);
      success(pos);
    },
    (e) => {
      if (e.code === 1) setPermission('location', false);
      failure(e);
    },
    options,
  );
}
export function preferredFont() {
  const raw = localStorage.getItem('wander-font-size');
  const old: Record<string, number> = { small: 14, medium: 15, large: 17 };
  return Math.min(24, Math.max(12, old[raw ?? 'medium'] || Number(raw) || 15));
}
