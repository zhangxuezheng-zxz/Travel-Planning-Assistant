# 移动端 PWA 接入与部署

> 对应《随心行 · 移动端两周冲刺同步》的 D1「PWA 三件套 + 二维码」。目标是同学在微信扫码就能用，浏览器里能添加到主屏幕，断网时不白屏。

## 已完成的改动

| 内容                                                                                       | 位置                                                                              |
| ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| 应用图标：192 / 512 / maskable 512 / iOS 180                                               | `apps/web/public/icons/`                                                          |
| Web App Manifest（独立显示、名称、主题色、图标）                                           | `apps/web/public/manifest.webmanifest`                                            |
| 页面元信息（`viewport-fit=cover`、`interactive-widget=resizes-content`、iOS 独立模式标签） | `apps/web/index.html`                                                             |
| Service Worker（离线外壳、静态资源缓存、导航离线回退）                                     | `apps/web/public/sw.js`                                                           |
| 生产构建注册与首次资源补缓存                                                               | `apps/web/src/pwa/register.ts`                                                    |
| 离线提示、微信内「在浏览器打开」引导、iOS 添加到主屏幕提示、Android 安装按钮               | `apps/web/src/pwa/MobileNotices.tsx`                                              |
| 刘海屏 / 状态栏安全区适配                                                                  | `apps/web/src/features/shell/shell.css`、`apps/web/src/features/profile/auth.css` |
| 生产构建预览代理（本地验证 SW 与真实接口）                                                 | `apps/web/vite.config.ts` 的 `preview` 配置                                       |

### 运行机制

- Service Worker 只在 Vite 的 `production` mode 注册；`npm run dev` 和 `npm run dev:shared` 不会启用，避免缓存未带哈希的开发模块。
- `sw.js` 的 `CACHE` 名为 `suixin-shell-v1`，安装时预缓存 `/`、`/index.html`、manifest 与图标。
- 页面首次加载完成后把已经加载的同源 JS/CSS/图片通过 `CACHE_URLS` 交给 SW，保证「访问过一次后断网也能打开」。
- 页面导航采用网络优先，失败时回退到缓存的 `index.html`；静态资源采用缓存优先。`/api/` 请求不经过缓存，避免返回过期的登录态或业务数据。
- 微信内不会显示安装提示，而是提示用户点右上角 `···` →「在浏览器打开」；iOS 提示通过分享菜单「添加到主屏幕」；Android Chrome / Edge 在浏览器支持时显示安装按钮。
- 断网时在页面底部（底部导航上方）显示「当前离线：已加载的页面仍可查看，联网后会自动恢复」。

## 本地验证

在 `travel-planner-v2-framework/` 下执行：

```powershell
npm run test --workspace=@travel/web
npm run typecheck --workspace=@travel/web
npm run build --workspace=@travel/web
cd apps/web
npx vite preview
```

打开 <http://127.0.0.1:4173>：

1. DevTools → Application → Manifest：名称「随心行」、`display: standalone`、四个图标均可加载。
2. Application → Service Workers：`/sw.js` 处于 activated 状态；Cache Storage 中能看到 `suixin-shell-v1` 及 `assets/index-*.js`、`assets/index-*.css`。
3. Network 选择 Offline 后刷新：登录外壳仍能显示，底部出现离线提示。
4. 手机浏览器或 DevTools 设备模拟（微信 UA）可看到相应的「在浏览器打开 / 添加到主屏幕」引导。

`apps/web/tests/pwa.test.mjs` 已把 manifest、图标尺寸、index.html 元信息、SW 预缓存和注册条件固化为测试，当前 `@travel/web` 共 125 个测试全部通过。

## 发布与部署

```powershell
npm run package:server
```

生成 `apps/api/.data/server-release.tar.gz` 与 `.sha256`，发布包包含 `apps/web/dist` 中的 manifest、`sw.js`、图标与新的 `index.html`。

### 2026-12-16 已部署到 120.53.94.209

文档原定的 `124.220.224.77` 从开发机访问 22/80/443 均超时，经确认本次先部署到可连通的 `120.53.94.209`。该机器使用与共享环境不同的自定义目录结构：

| 内容               | 路径 / 值                                                                     |
| ------------------ | ----------------------------------------------------------------------------- |
| 发布包（本次）     | SHA256 `c27b2b6cfdb2d789c25245e93eed17506d7bf54d3ac51a54c6e50b1d99eb94bb`     |
| 新发布目录         | `/home/ubuntu/travel-planner/releases/20261216-pwa`                           |
| 网页发布目录       | `/var/www/travel-planner/releases/20261216-pwa`                               |
| 旧发布（回滚目标） | API `20261211-sjy`，网页 `20261211-sjy`                                       |
| 发布前数据库备份   | `/home/ubuntu/travel-planner/shared/backup-20261216-pwa-pre.sql.gz`           |
| 本次新增迁移       | `202612110004_verified_route_cache`（新 API 需要 `trip_verified_plans` 等表） |
| 证书续期定时器     | `travel-planner-cert-renew.timer`（每天 4 次，证书有效期约 6 天）             |

部署使用 `deploy-20261216-pwa.sh`：校验发布包、备份数据库、复用上一发布目录的 `node_modules`、执行迁移、切换 API 符号链接并重启 `travel-planner-api`，再把 `apps/web/dist` 复制到新的网页发布目录、切换 `current`。Nginx 默认缺少 `.webmanifest` 的 MIME 映射，已在 `/etc/nginx/mime.types` 中补入 `application/manifest+json webmanifest;` 并重载（原文件备份为 `/etc/nginx/mime.types.bak-20261216`）。

回滚方式（数据库迁移为向前兼容新增，回滚代码不会回滚表结构）：

```bash
cd /home/ubuntu/travel-planner
ln -sfn /home/ubuntu/travel-planner/releases/20261211-sjy current
sudo systemctl restart travel-planner-api
sudo ln -sfn /var/www/travel-planner/releases/20261211-sjy /var/www/travel-planner/current
```

部署后检查：

```bash
curl -I https://120.53.94.209/manifest.webmanifest   # 200，application/manifest+json
curl -I https://120.53.94.209/sw.js                  # 200，application/javascript
curl -s https://120.53.94.209/ | grep manifest       # index.html 已包含 manifest 链接
sudo systemctl list-timers travel-planner-cert-renew.timer
```

已在 120.53.94.209 上实测：`/api/ready` 返回数据库就绪；manifest、Service Worker、图标和 `index.html` 均通过 HTTPS 正常返回；无头 Chrome 使用忽略本地证书拦截的参数访问生产 HTTPS 时，Service Worker 成功激活，缓存中生成 `suixin-shell-v1`，断网刷新后仍显示登录外壳和离线提示。

> `124.220.224.77` 的证书与续期服务待该服务器恢复连通后再检查；本次没有改动它。

## 二维码

- 当前入口（2026-12-16 起）：`docs/deploy/qrcode-120.53.94.209.png`，内容为 `https://120.53.94.209`。
- 文档原定入口 `124.220.224.77` 的二维码保留为 `docs/deploy/qrcode-124.220.224.77.png`，待该服务器恢复并同步部署后再启用。

微信扫码必须打开 HTTPS 入口，才能使用 Service Worker、添加到主屏幕和定位；服务器当前 HTTP 仍可访问，作为备用入口，尚未强制跳转 HTTPS。
