/* 随心行 Service Worker：缓存应用外壳与已加载的静态资源，断网时仍可打开页面。 */
const CACHE = 'suixin-shell-v1';
const CORE = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
];

const OFFLINE_HTML =
  '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width, initial-scale=1">' +
  '<meta name="theme-color" content="#126c65"><title>随心行</title></head>' +
  '<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#f5f7fa;color:#192336;' +
  "font-family:system-ui,-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;text-align:center\">" +
  '<main><h1 style="font-size:22px;margin:0 0 10px">当前离线</h1>' +
  '<p style="margin:0 0 18px;color:#647086">请检查网络后再试，已加载的页面仍可查看。</p>' +
  '<button onclick="location.reload()" style="border:0;border-radius:10px;padding:10px 22px;' +
  'background:#126c65;color:#fff;font-size:15px">重新加载</button></main></body></html>';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(CORE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('suixin-') && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

// 页面首次加载后把已经拿到的 JS/CSS/图片交给 SW 缓存，使第一次访问后就能离线打开。
self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || data.type !== 'CACHE_URLS' || !Array.isArray(data.urls)) return;
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      Promise.all(
        data.urls.map(async (value) => {
          if (typeof value !== 'string') return;
          try {
            const url = new URL(value, self.location.origin);
            if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
            if (await cache.match(url.href)) return;
            const response = await fetch(url.href, { cache: 'no-cache' });
            if (response.ok && (response.type === 'basic' || response.type === 'default')) {
              await cache.put(url.href, response);
            }
          } catch {
            /* 单个资源缓存失败不影响其余资源。 */
          }
        }),
      ),
    ),
  );
});

function canCache(response) {
  return response && response.ok && (response.type === 'basic' || response.type === 'default');
}

function putInCache(key, response) {
  if (!canCache(response)) return;
  const copy = response.clone();
  caches
    .open(CACHE)
    .then((cache) => cache.put(key, copy))
    .catch(() => {});
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  // 页面导航：优先联网取最新 HTML，失败时回退到缓存的 index.html。
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          putInCache('/index.html', response);
          return response;
        })
        .catch(async () => {
          const cached = (await caches.match('/index.html')) || (await caches.match('/'));
          if (cached) return cached;
          return new Response(OFFLINE_HTML, {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          });
        }),
    );
    return;
  }

  // 静态资源：缓存优先，后台更新；断网时使用已缓存副本。
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request)
        .then((response) => {
          putInCache(request, response);
          return response;
        })
        .catch(() => caches.match(request));
    }),
  );
});
