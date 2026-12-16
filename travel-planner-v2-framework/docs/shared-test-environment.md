# 团队共享测试环境

## 使用

在线入口：<https://120.53.94.209>。需要调试前端时，从仓库根目录进入工程：

```bash
git clone --single-branch --branch main https://github.com/zhangxuezheng-zxz/Travel-Planning-Assistant.git
cd Travel-Planning-Assistant/travel-planner-v2-framework
npm ci
npm run dev:shared
```

打开 <http://localhost:5173>。测试者只需 Node.js 22.12 以上和 npm，推荐 Node.js 24；无需本地数据库、SMTP 授权码和服务器 SSH 密码。前端的 `/api` 请求由 Vite 代理到公共 HTTPS 接口。需要其他端口时使用 `npm run dev:shared -- --port 5176`。

注册时填写自己的真实邮箱，点击获取验证码，在邮件中查收六位验证码并完成注册。验证码五分钟内有效，同用途六十秒后可重发。每个目标每小时最多五次，来源也有限频。登录使用邮箱和密码，忘记密码使用已验证邮箱找回。真实短信暂不可用。

这是团队共用的测试数据库；每个账号通过身份校验访问自己的资料和行程。原本在个人电脑独立数据库里创建的账号不会自动迁入。新环境已有北京十八个景点和原有杭州演示目录。

## 环境选择

| 命令               | 后端与数据                                         |
| ------------------ | -------------------------------------------------- |
| npm run dev:shared | 公网共享测试后端，只启动本地前端                   |
| npm run dev:web    | 由个人 .env 的 API_PROXY_TARGET/PORT 决定          |
| npm run dev        | 启动个人本地 API 和前端，需要自己的数据库配置      |
| npm run test:auth  | 专用 AUTH_TEST_DATABASE_URL，库名必须以 _test 结尾 |

共享入口独立于个人 .env 中的本地 API_PROXY_TARGET。只有 SHARED_API_PROXY_TARGET 会覆盖共享接口默认值，而且必须为不带路径、账号密码的 HTTPS origin。这个地址是公开配置，里面不应放任何密钥。

## 服务器布局

- API：systemd 的 `travel-planner-api.service`，仅监听 127.0.0.1:3000，代码来自 `/home/ubuntu/travel-planner/current`。
- PostgreSQL：Docker Compose 项目 `tpa-b-db` 中的 `tpa-b-db-postgres-1`；应用数据库 `travel_planner_app`、应用角色 `travel_planner_app`，宿主端口仅绑定 127.0.0.1:55432。
- 发布目录：`/home/ubuntu/travel-planner/releases/`，`current` 指向当前发布。
- 私有环境文件：`/home/ubuntu/travel-planner/shared/.env`，权限 600。
- 私有媒体与数据库备份：`/home/ubuntu/travel-planner/shared/`（备份名为 `backup-<发布名>-pre.sql.gz`）。
- 网页：`/var/www/travel-planner/current`，由 Nginx 提供。
- 公网：Nginx 同时监听 80 和 443；访问 HTTPS 才能使用 PWA、离线缓存和定位。当前未强制从 HTTP 跳转 HTTPS。

邮件配置、数据库密码、JWT 签名密钥不进入发布包、网页和 GitHub。用户数据保存在 PostgreSQL 中，不在应用发布目录里。

`TRUST_PROXY=loopback` 仅在服务器由本机 Nginx 代理时启用。Nginx 必须用实际连接地址替换 X-Forwarded-For，防止伪造来源 IP。独立本地开发默认关闭代理信任。

## HTTPS 与维护

使用 Let's Encrypt 的 shortlived IP 证书（证书名 `travel-planner-ip`），不需要额外域名。证书寿命约六天，通过 `travel-planner-cert-renew.timer` 每天在 00、06、12、18 点附近检查，成功后校验并重载 Nginx。

```bash
sudo systemctl status travel-planner-api nginx
sudo journalctl -u travel-planner-api -n 100 --no-pager
sudo systemctl list-timers travel-planner-cert-renew.timer
sudo /opt/travel-planner-certbot/bin/certbot certificates
```

IP 证书签发与续期方法参考 [Let's Encrypt 官方说明](https://letsencrypt.org/2026/03/11/shorter-certs-certbot)。

## 发布更新

在开发电脑完成测试后：

```bash
npm run package:server
```

发布包为 `apps/api/.data/server-release.tar.gz`，同时生成 SHA256 文件。打包采用白名单，只包含构建产物、运行所需包描述、迁移、景点目录和 deploy 模板，不包含 `.env`、`.data`、`node_modules`。

将发布包通过可信 SSH 通道上传到服务器的以下位置：

```text
/home/ubuntu/travel-planner/server-release.tar.gz
/home/ubuntu/travel-planner/server-release.sha256
```

再把仓库里的 [deploy/activate-120.sh](../deploy/activate-120.sh) 上传到服务器（如 `/home/ubuntu/travel-planner/activate-120.sh`），使用新的发布目录名执行：

```bash
bash /home/ubuntu/travel-planner/activate-120.sh 20261217-mobile
```

脚本会校验 SHA256、备份数据库、解压新发布、复用上一版 `node_modules`、执行迁移、切换 API 符号链接、重启并等待 `travel-planner-api` 就绪，再发布网页、补齐 `.webmanifest` 的 MIME 映射并重载 Nginx。API 启动失败时会自动切回上一版代码目录。**如果依赖发生变化，需要在执行迁移前进入新发布目录运行 `npm ci --omit=dev --ignore-scripts`，不能直接复用旧依赖。**

发布前的旧代码目录和旧网页目录会保留在 releases 下，可用于排查或人工回滚。回退代码目录不会自动回退数据库结构；正式发布前应保留并验证数据库备份。

> 仓库中的 `deploy/activate.sh` 和 `deploy/nginx.conf` 是原共享环境（124.220.224.77）的模板，不适用于当前 120 服务器。当前入口为 120.53.94.209。
