import { localRoutePreview } from './dev-route-preview.ts';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import { resolveDevApiTarget } from './dev-api-target.ts';

const appDir = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig(({ mode }) => {
  const envDir = resolve(appDir, '../..');
  const env = loadEnv(mode, envDir, '');
  const apiTarget = resolveDevApiTarget(mode, env);
  return {
    root: appDir,
    envDir,
    plugins: [
      react(),
      localRoutePreview(apiTarget.startsWith('https://') ? env.AMAP_WEB_SERVICE_KEY : undefined),
    ],
    // 工作区CJS引擎更新后，旧预编译缓存曾导致页面白屏；开发启动时重新生成。
    optimizeDeps: {
      include: ['@travel/shared/recommendation-engine', '@travel/shared/trip-logistics'],
      force: mode === 'development',
    },
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      proxy: { '/api': { target: apiTarget, changeOrigin: true } },
    },
    // 生产构建预览：用于本地验证 Service Worker、离线打开与真实接口。
    preview: {
      host: '127.0.0.1',
      port: 4173,
      strictPort: true,
      proxy: { '/api': { target: apiTarget, changeOrigin: true } },
    },
  };
});
