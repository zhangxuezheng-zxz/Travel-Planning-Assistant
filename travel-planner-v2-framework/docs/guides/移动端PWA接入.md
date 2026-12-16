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

### 2026-12-17 手机端适配与必改项

- **注册表单重载不丢**：`AuthPage` 把模式、昵称、邮箱、密码、验证码等保存在 sessionStorage；`VerificationCode` 恢复剩余冷却时间，登录成功后清空。切换邮箱再回来即使页面被浏览器重载，表单和验证码仍在。
- **首页地图始终显示用户位置**：地图单独保存设备定位点，缩放、拖动或浏览城市后标记不会消失；右下角增加「我的位置」按钮可一键回到定位点。
- **城市选择按省份分层**：首页和新建行程都先展示省级行政区，点击省份再展示地级市；输入关键词仍支持按城市、行政区编码或省份搜索。省份/城市目录来自 `/destinations?level=province|city`。
- **行程列表视觉**：序号改为图片上的白色文字，去掉白色底块；卡片整体裁切消除圆角外的白边；左滑箭头视觉隐藏，左滑与操作功能保持不变（键盘聚焦时仍可显示）。
- **生成行程时调整游览时长**：预览页「调整」中增加时长输入（15–720 分钟），显示目录建议时长；修改后立即影响当天总时长、容量提示、排序后的开始时间和保存结果。`scheduleGroups` 支持按景点覆盖建议时长。
- **全程规划设置**：改为圆角卡片，统一标题、状态、时间模式、快捷入口、确认区和提示文案的层级与间距。
- **住宿说明折叠**：住宿面板顶部的三步说明默认收起，点击「住宿填写说明」才展开。
- **交通、出发、行李面板**：交通提示改为信息卡片，空状态增加图标和层级；出发面板标题为「出发」，把「启用本次出发提醒」选项直接放在标题下方，去掉多余留白和分隔线，不再额外显示「出发提醒」小字；行李面板重做提醒卡、天气卡、建议列表、已选清单与添加框。
- **移除未实现的聊天入口**：首页导入行程后不再显示「帮我优化景点之间的路线」「推荐行程沿途的美食」「哪些天的安排可以放宽松？」三个快捷按钮。
- **主题色排查**：补全主题变量在首页、行程、住宿、交通、出发、行李、足迹、登录页和全局提示中的使用；足迹地图 5 档色阶跟随主题；页面加载时即应用保存的主题，未登录页也生效。

本地 `@travel/web` 测试增加到 130 个并通过；用 390×844 无头 Chrome 走通注册表单重载、城市两级选择、定位与地图拖动、生成行程修改时长并保存、住宿/交通/出发/行李/全程规划设置面板、蓝色主题刷新，以及未登录页主题。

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

`apps/web/tests/pwa.test.mjs` 已把 manifest、图标尺寸、index.html 元信息、SW 预缓存和注册条件固化为测试；城市分层、游览时长覆盖也各有测试，当前 `@travel/web` 共 130 个测试全部通过。

## 发布与部署

```powershell
npm run package:server
```

生成 `apps/api/.data/server-release.tar.gz` 与 `.sha256`，发布包包含 `apps/web/dist` 中的 manifest、`sw.js`、图标与新的 `index.html`。

### 2026-12-16 已部署到 120.53.94.209

团队已确定最终入口为 `https://120.53.94.209`；此前文档中的 `124.220.224.77` 从开发机访问 22/80/443 均超时，不再作为当前入口。该机器使用与旧共享环境不同的自定义目录结构：

| 内容               | 路径 / 值                                                                     |
| ------------------ | ----------------------------------------------------------------------------- |
| 发布包（本次）     | SHA256 `c27b2b6cfdb2d789c25245e93eed17506d7bf54d3ac51a54c6e50b1d99eb94bb`     |
| 新发布目录         | `/home/ubuntu/travel-planner/releases/20261216-pwa`                           |
| 网页发布目录       | `/var/www/travel-planner/releases/20261216-pwa`                               |
| 旧发布（回滚目标） | API `20261211-sjy`，网页 `20261211-sjy`                                       |
| 发布前数据库备份   | `/home/ubuntu/travel-planner/shared/backup-20261216-pwa-pre.sql.gz`           |
| 本次新增迁移       | `202612110004_verified_route_cache`（新 API 需要 `trip_verified_plans` 等表） |
| 证书续期定时器     | `travel-planner-cert-renew.timer`（每天 4 次，证书有效期约 6 天）             |

首次即 2026-12-16 的发布使用 `deploy-20261216-pwa.sh`：校验发布包、备份数据库、复用上一发布目录的 `node_modules`、执行迁移、切换 API 符号链接并重启 `travel-planner-api`，再把 `apps/web/dist` 复制到新的网页发布目录、切换 `current`。Nginx 默认缺少 `.webmanifest` 的 MIME 映射，已在 `/etc/nginx/mime.types` 中补入 `application/manifest+json webmanifest;` 并重载（原文件备份为 `/etc/nginx/mime.types.bak-20261216`）。

### 2026-12-17 手机端适配与必改项发布

本次改动提交后使用仓库新增的 [deploy/activate-120.sh](../deploy/activate-120.sh) 发布，不再使用一次性的发布脚本。

| 内容               | 路径 / 值                                                              |
| ------------------ | ---------------------------------------------------------------------- |
| 发布名             | `20261217-mobile`                                                      |
| 发布包 SHA256      | `46af0edf22de2ed468ef8d3e19e57e3660938750a70a4428aafe8755194ad185`     |
| API 发布目录       | `/home/ubuntu/travel-planner/releases/20261217-mobile`                 |
| 网页发布目录       | `/var/www/travel-planner/releases/20261217-mobile`                     |
| 旧发布（回滚目标） | API / 网页均为 `20261216-pwa`                                          |
| 发布前数据库备份   | `/home/ubuntu/travel-planner/shared/backup-20261217-mobile-pre.sql.gz` |
| 新增迁移           | 无（沿用已应用的 `202612110004_verified_route_cache`）                 |

发布脚本在迁移前复制上一版生产依赖；如果后续提交修改了 dependencies，需要先在新发布目录执行 `npm ci --omit=dev --ignore-scripts`。Nginx 的 `.webmanifest` MIME 映射若已存在会跳过补写。

### 2026-12-17 反馈修正发布

- 移除首页导入行程后未实现的三个聊天快捷入口。
- 出发面板去掉额外的「出发提醒」小字，只保留标题「出发」，把「启用本次出发提醒」选项直接放在标题下方，并去掉多余的空白和分隔线。

| 内容               | 路径 / 值                                                                |
| ------------------ | ------------------------------------------------------------------------ |
| 发布名             | `20261217-feedback`                                                      |
| 发布包 SHA256      | `5737487d7e84a2ef897fa681ec820caa38044ca06ac556dea0f1c990e624d204`       |
| API 发布目录       | `/home/ubuntu/travel-planner/releases/20261217-feedback`                 |
| 网页发布目录       | `/var/www/travel-planner/releases/20261217-feedback`                     |
| 旧发布（回滚目标） | `20261217-mobile`                                                        |
| 发布前数据库备份   | `/home/ubuntu/travel-planner/shared/backup-20261217-feedback-pre.sql.gz` |
| 新增迁移           | 无                                                                       |

回滚方式（数据库迁移为向前兼容新增，回滚代码不会回滚表结构）：

```bash
cd /home/ubuntu/travel-planner
ln -sfn /home/ubuntu/travel-planner/releases/20261217-mobile current
sudo systemctl restart travel-planner-api
sudo ln -sfn /var/www/travel-planner/releases/20261217-mobile /var/www/travel-planner/current
```

部署后检查：

```bash
curl -I https://120.53.94.209/manifest.webmanifest   # 200，application/manifest+json
curl -I https://120.53.94.209/sw.js                  # 200，application/javascript
curl -s https://120.53.94.209/ | grep manifest       # index.html 已包含 manifest 链接
sudo systemctl list-timers travel-planner-cert-renew.timer
```

已在 120.53.94.209 上实测：`/api/ready` 返回数据库就绪；manifest、Service Worker、图标和 `index.html` 均通过 HTTPS 正常返回；无头 Chrome 使用忽略本地证书拦截的参数访问生产 HTTPS 时，Service Worker 成功激活，缓存中生成 `suixin-shell-v1`，断网刷新后仍显示登录外壳和离线提示。

> 旧的 `124.220.224.77` 已不再作为团队入口；相关部署模板和历史二维码仅保留作记录。

## 二维码

- 当前入口：`docs/deploy/qrcode-120.53.94.209.png`，内容为 `https://120.53.94.209`。
- 旧入口 `124.220.224.77` 的二维码保留为 `docs/deploy/qrcode-124.220.224.77.png`，不再作为主入口使用。

微信扫码必须打开 HTTPS 入口，才能使用 Service Worker、添加到主屏幕和定位；服务器当前 HTTP 仍可访问，作为备用入口，尚未强制跳转 HTTPS。
