/**
 * 仅在正式构建中注册 Service Worker。
 * 开发模式下 Vite 按需提供未带哈希的模块，缓存它们会导致热更新失效。
 */
export function registerServiceWorker() {
  // 用 Vite 的 mode 判断：本地 .env 会把 NODE_ENV 设为 development，
  // 但正式构建仍然使用 production mode，不能因此漏掉 Service Worker。
  if (import.meta.env.MODE !== 'production' || !('serviceWorker' in navigator)) return;

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .then(async (registration) => {
        await navigator.serviceWorker.ready;
        const worker = registration.active;
        if (!worker) return;
        // 首次访问时页面资源在 SW 接管前就已加载，需要主动告知 SW 缓存它们，
        // 这样“访问过一次 → 断网再打开”也能显示完整界面。
        const urls = new Set<string>(['/', window.location.pathname]);
        for (const entry of performance.getEntriesByType('resource')) {
          try {
            const url = new URL(entry.name);
            if (url.origin !== window.location.origin || url.pathname.startsWith('/api/')) continue;
            urls.add(url.pathname + url.search);
          } catch {
            /* 忽略无法解析的条目。 */
          }
        }
        worker.postMessage({ type: 'CACHE_URLS', urls: [...urls] });
      })
      .catch(() => {
        /* 注册失败不影响正常网页使用。 */
      });
  });
}
