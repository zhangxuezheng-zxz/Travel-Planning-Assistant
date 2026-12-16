import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const publicDir = fileURLToPath(new URL('../public/', import.meta.url));
const webDir = fileURLToPath(new URL('../', import.meta.url));
const manifest = JSON.parse(readFileSync(resolve(publicDir, 'manifest.webmanifest'), 'utf8'));
const indexHtml = readFileSync(resolve(webDir, 'index.html'), 'utf8');
const serviceWorker = readFileSync(resolve(publicDir, 'sw.js'), 'utf8');

function pngSize(path) {
  const buffer = readFileSync(path);
  assert.equal(buffer.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', '不是有效的 PNG');
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

test('manifest 声明独立显示、主题色和中文名称', () => {
  assert.equal(manifest.name, '随心行');
  assert.equal(manifest.short_name, '随心行');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.lang, 'zh-CN');
  assert.match(manifest.theme_color, /^#[0-9a-f]{6}$/i);
});

test('manifest 的 192 与 512 图标文件存在且尺寸正确', () => {
  const sizes = new Map(
    manifest.icons
      .filter((icon) => icon.type === 'image/png')
      .map((icon) => [icon.src, icon.sizes]),
  );
  for (const required of [
    '/icons/icon-192.png',
    '/icons/icon-512.png',
    '/icons/icon-maskable-512.png',
  ]) {
    assert.ok(sizes.has(required), `manifest 缺少图标 ${required}`);
    const file = resolve(publicDir, required.slice(1));
    assert.ok(existsSync(file), `图标文件不存在：${required}`);
    const { width, height } = pngSize(file);
    assert.equal(
      `${width}x${height}`,
      sizes.get(required),
      `图标尺寸与 manifest 不一致：${required}`,
    );
  }
  assert.ok(
    manifest.icons.some((icon) => icon.purpose === 'maskable'),
    'manifest 需要声明 maskable 图标',
  );
});

test('index.html 引用 manifest、图标并开启安全区适配', () => {
  assert.match(indexHtml, /<link rel="manifest" href="\/manifest\.webmanifest"/);
  assert.match(indexHtml, /rel="apple-touch-icon"[^>]*href="\/icons\/apple-touch-icon\.png"/);
  assert.match(indexHtml, /viewport-fit=cover/);
  assert.match(indexHtml, /interactive-widget=resizes-content/);
  assert.match(indexHtml, /apple-mobile-web-app-capable/);
});

test('Service Worker 预缓存应用外壳与图标，并注册离线回退', () => {
  const coreBlock = serviceWorker.match(/const CORE = \[([\s\S]*?)\];/);
  assert.ok(coreBlock, 'sw.js 缺少 CORE 预缓存列表');
  const core = [...coreBlock[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);
  for (const required of ['/', '/index.html', '/manifest.webmanifest', '/icons/icon-192.png']) {
    assert.ok(core.includes(required), `CORE 缺少 ${required}`);
  }
  for (const url of core) {
    if (url === '/') continue;
    const file =
      url === '/index.html' ? resolve(webDir, 'index.html') : resolve(publicDir, url.slice(1));
    assert.ok(existsSync(file), `预缓存文件不存在：${url}`);
  }
  assert.match(serviceWorker, /request\.mode === 'navigate'/);
  assert.match(serviceWorker, /caches\.match\('\/index\.html'\)/);
  assert.match(serviceWorker, /url\.pathname\.startsWith\('\/api\/'\)/);
});

test('Service Worker 只在正式构建中注册，且注册路径为 /sw.js', () => {
  const registerSource = readFileSync(resolve(webDir, 'src/pwa/register.ts'), 'utf8');
  assert.match(registerSource, /import\.meta\.env\.MODE !== 'production'/);
  assert.match(registerSource, /serviceWorker\s*\n?\s*\.register\('\/sw\.js'/);
  assert.match(registerSource, /CACHE_URLS/);
});
