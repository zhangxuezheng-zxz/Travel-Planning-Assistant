# 随心行（travel-planner-v2-framework）

当前版本支持注册登录、行程创建与保存、每日地图路线、景点详情与开放时间提醒、跨天移动预览、门票与预约标记、每日时间轴和出游模式。行程结束后可在详情页一键把日程地点关联为足迹（自动去重并点亮城市）。公共交通可查看高德返回的线路、上下车站、出入口和步行衔接，并跳转高德查看指定两站之间的路线。页面采用实景封面、暖米色背景和墨绿工具栏。

## 团队共享测试

在线测试地址：<https://120.53.94.209>。邮箱验证码通过真实 SMTP 发送，注册后使用邮箱和密码登录；短信服务尚未配置。

拉取本分支后，在本目录执行：

```bash
npm ci
npm run dev:shared
```

然后打开 <http://localhost:5173>。此方式只启动本地前端，默认连接共享测试后端，不需要复制 `.env`、安装本地 PostgreSQL 或提供 SMTP 授权码。需要 Node.js 22.12 以上，推荐使用 Node.js 24。

`npm run dev` 仍用于独立本地前后端开发，需要自行配置数据库和邮件服务。共享环境与本地环境使用各自的账号和数据。

### 出行提醒与隐私设置

升级时先执行 `npm run db:migrate`，再启动新版 API 和前端。「我的」中的通知和隐私偏好保存在当前账号下。首次上传媒体需确认授权，关闭后服务端会拒绝新文件。自动定位默认关闭，开启时还需当前浏览器允许使用位置。

定时提醒默认开启，页面在前台每 30 秒检查一次。购票、值机和出发通知在到期后一小时内有效。未装好的行李只显示待办红点，全部装好或行程结束后自动消失。

邮件提醒默认关闭。使用 `AUTH_DELIVERY_MODE=provider` 和已有的 `SMTP_*` 配置时，已验证邮箱的用户可单独开启。保持 API 运行，后台每分钟检查一次，向账号的已验证邮箱发送提醒标题。`local` 模式不会发送邮件。导入系统日历的提醒由设备管理。
详细配置及维护说明见 [共享测试环境](docs/shared-test-environment.md) 和 [登录鉴权与个人资料](docs/auth-profile.md)。

配置 `.env` 并运行 `npm run db:migrate` 后，可执行 `npm run db:seed:beijing` 导入北京 18 个景点，执行 `npm run db:seed:b` 导入杭州目录。北京导入脚本支持重复运行，使用版本化的景点坐标和共享目录中的简介、开放时间。API 密钥按 `.env.example` 配置。

预约标记、住宿、行李清单和游览进度保存在当前浏览器，并按用户与行程区分。行程本身通过后端保存到 PostgreSQL。前端接入见 [随心行接入说明](docs/随心行-前端接入说明.md)，下文原始架构和分工记录保留作历史背景。

- C负责创建行程前端、规则推荐与行程业务；A负责正式外层页面；B协作核实景点及地图；D负责真实足迹和手账。
- 路线查询需配置服务端高德 Key，底图需浏览器 Key 和安全密钥。路线结果标明来源，人工调序的时间预览使用规则预留。
- 上传时保留全部增量迁移、迁移data快照、共享目录和推荐引擎；不要上传.env、node_modules、数据库文件或本地视频。
- 所有命令在此子目录执行。根目录.github/workflows/travel-planner-v2.yml为GitHub自动检查入口。
- Windows检出保留现有换行风格，Prettier使用endOfLine:auto，避免仅因CRLF误报。

这是四人旅行项目共用的工程，沿用 React、NestJS 和 PostgreSQL。基础工程与 B 的地点目录、规则推荐、方案持久化和地图/可选模型适配已实现；前端业务页面、C 的登录/行程与 D 的地图手账仍待开发。

## 先看现有问题与重构方案

主文档：[现有代码问题分析与重构架构](docs/architecture/架构与重构.md)。文档从原代码已复现的开发注入失败、无效迁移状态命令等问题出发，说明保留的设计、已经调整的代码和目标业务架构。

基础重构的历史结果见 [架构验证记录](docs/architecture/架构与重构.md)，B 的当前结果见 [B 验证记录](docs/records/验证记录-B.md)。全员维护同一份 [接口与数据约定](docs/接口与数据约定.md)，避免接口名称和字段分叉。

## 项目架构与四人分工

四个人开始独立开发时，先看 [四人并行开发总览](docs/architecture/架构与重构.md)。其中提供统一接口契约、A/B/C/D 四份个人开发说明、共同示例数据和联调验收清单；业务接口仍需按说明实现。

产品分为“旅行前的智能行程规划”和“旅行后的地图足迹与图文手账”两条主流程。详细设计见 [项目架构与四人分工](docs/architecture/架构与重构.md)，包含目录规划、数据库、接口边界和开发顺序。

| 成员 | 负责方向                                         |
| ---- | ------------------------------------------------ |
| A    | 统一前端、创建行程表单、行程编辑页与接口联调     |
| B    | 景点数据、外部 API、路线查询与智能推荐方案       |
| C    | 登录鉴权、日期与偏好保存、景点选择和行程业务后端 |
| D    | 到访记录、地图点亮、图片随笔、媒体存储与地图组件 |

推荐方案经用户确认后由 C 保存为行程，地图点亮依据真实到访记录计算。B 已提供推荐能力；登录、正式行程和手账尚待接入。B 默认拒绝未认证业务请求，C 需要按接口文档注册真实令牌校验器。

## B 的开发与联调

完整的执行顺序、输入与预期结果见 [B 完整测试流程与用例](docs/delivery/B-验收汇总.md)，另提供 [Postman 请求集](docs/examples/B-接口测试.postman_collection.json)。

应用迁移后运行 `npm run db:seed:b`，显式导入统一的杭州演示目录；此命令不创建用户。`npm test` 包含 B 的快速测试；真实 PostgreSQL 测试单独运行：

```powershell
$env:TEST_DATABASE_URL = 'postgresql://你的用户:你的密码@localhost:5432/travel_planner_b_test'
npm run test:integration:b
```

先自行创建专用测试库。脚本要求库名以 `_test` 结尾，每次在独立 schema 内测试并清理，不清空其他 schema。测试身份仅由测试装配注入。

地图配置使用服务端 `AMAP_WEB_SERVICE_KEY`。未配置时仅短距离步行可明确估算；推荐会尝试将缺少路线的景点分到其他日期，必要路线仍不可得时返回 503。模型默认关闭，启用需 `B_LLM_ENABLED=true` 和完整的 `LLM_API_BASE_URL`、`LLM_API_KEY`、`LLM_MODEL`；使用兼容 Chat Completions 且支持严格 JSON Schema 的服务，失败保留规则结果。真实 Key 调用与联合业务流程是否通过，以验证记录为准。

服务器现有的免费开源模型部署、数据库/模型双隧道、完整验收命令与功能证据矩阵见 [B 全面验收与开源模型](docs/delivery/B-验收汇总.md)。模型可独立设置 `B_LLM_TIMEOUT_MS`；真实 CPU 推理验收会保存 prompt 和原始回复。

## 技术栈

- Web：React、TypeScript、Vite
- API：NestJS、TypeScript、REST；健康检查已提供
- 数据库：PostgreSQL；迁移工具：node-pg-migrate
- 开发环境：Docker Compose + PostgreSQL
- 代码规范：ESLint、Prettier、TypeScript strict
- CI：迁移、lint、类型检查、构建和基础运行测试

## 当前 B 环境：服务器数据库

数据库运行在 120.53.94.209 的 Docker 中，本地运行 Node.js，通过 SSH 隧道连接。服务器开发库、独立测试库与本地 .env 已配置，使用方式见 [服务器开发与测试](docs/guides/服务器开发与测试.md)。

第一个终端运行 `npm run db:tunnel:b` 并按提示输入 SSH 密码，保持连接；第二个终端运行 `npm run test:integration:b` 或 `npm run dev:api`。本地无需启动 Docker。数据库密码不写入仓库。

## 其他环境的启动方式

需要 Node.js 22.12+、npm 和已运行的 PostgreSQL。也可以通过 Docker Desktop 启动下面的数据库服务。

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm ci
docker compose up -d postgres
```

确认数据库已就绪后执行；使用自己安装的 PostgreSQL 时，修改 `.env` 中的 `DATABASE_URL`，并跳过上面的 Docker 数据库启动命令。

```powershell
npm run db:migrate
npm run dev
```

前端地址：<http://localhost:5173>；API 健康检查：<http://localhost:3000/api/health>；数据库就绪检查：<http://localhost:3000/api/ready>。

开发模式先用 tsc 编译，再监视并运行编译产物，确保 NestJS 构造器注入元数据与构建模式一致。修改后端 `PORT` 时，Vite 开发代理自动跟随；需要其他代理目标时配置 `API_PROXY_TARGET`。

`/api/health` 只检查 API 存活；`/api/ready` 进行数据库连接检查，失败返回 503，不代表所有业务表或外部服务都已可用。

## 基础检查

```powershell
npm run lint
npm run typecheck
npm run build
npm test
```

`npm test` 先构建后端，再运行 Node 内置测试。基础测试使用测试替身和本地 HTTP 服务，不需要已经启动 PostgreSQL；真实迁移和整套 Docker 环境需要另行验证。

构建后，可使用 `npm run start --workspace=@travel/api` 运行 API。

## Docker 开发环境

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
docker compose up --build
```

Compose 启动 PostgreSQL 和开发容器，容器会先按锁文件同步依赖，再应用迁移并运行 API 与 Vite。开发期间源码从宿主机挂载，数据库数据保存在 Docker named volume `postgres_data` 中。该配置用于开发，正式部署方案待后续迭代。

## 环境变量

复制 `.env.example` 为 `.env`。`VITE_AMAP_WEB_KEY` 会进入浏览器，必须在高德控制台限制允许的域名；服务端地图 Key、LLM Key 仅放在服务端环境变量中。不要提交 `.env` 或真实密钥。

## 迁移

新增迁移：

```powershell
npm run db:migration:new --workspace=@travel/api -- add-something
```

应用迁移：`npm run db:migrate`；查看状态：`npm run db:migrate:status`。状态脚本只读默认 `public.pgmigrations` 表，显示 applied、pending 或 missing-file，不会执行迁移。已提交的迁移文件不要直接改写，应新增前向迁移。
