export const guidePath = '/guide/xiaohongshu';
export const keywordLimit = 60;

export function guideChannel(ua: string, touchPoints = 0) {
  if (/MicroMessenger/i.test(ua)) return 'wechat';
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (/Macintosh/i.test(ua) && touchPoints > 1))
    return 'mobile';
  return 'desktop';
}

export function guideUrl(keyword: string) {
  return `https://www.xiaohongshu.com/search_result?${new URLSearchParams({ keyword })}`;
}

export function guideAppUrl(keyword: string) {
  return `xhsdiscover://search/result?keyword=${encodeURIComponent(keyword)}`;
}

// 只将搜索词放进片段，切换浏览器时无需携带行程 ID、登录信息或请求参数。
export function guideHandoffUrl(keyword: string) {
  return `${guidePath}#${new URLSearchParams({ keyword })}`;
}

export function readGuideKeyword(hash: string) {
  const value = new URLSearchParams(hash.slice(1)).get('keyword')?.trim();
  return value && value.length <= keywordLimit ? value : '';
}

// 必须在用户点击时同步发起。页面仍可见只代表可能没打开，不能断言手机没安装 App。
export function launchGuideApp(keyword: string, onFallback: () => void, onLeave: () => void) {
  let finished = false;
  const timer = window.setTimeout(() => finish(document.hidden), 1600);
  function cancel() {
    finished = true;
    window.clearTimeout(timer);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', leave);
  }
  function finish(left: boolean) {
    if (finished) return;
    cancel();
    if (left) onLeave();
    else onFallback();
  }
  function leave() {
    finish(true);
  }
  function onVisibility() {
    if (document.hidden) leave();
  }
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', leave);
  try {
    window.location.assign(guideAppUrl(keyword));
  } catch {
    finish(false);
  }
  return cancel;
}
