# 全软件 TDD 测试工程：与 main 并行维护

恢复日期：2026-11-30。维护分支：`test`。本地交付目录：`F:\TPA\Test_coding\App_Test`，仓库目录：`APP_Test/`。

本工程覆盖整个旅行规划软件：注册登录、邮箱验证与账号安全、个人资料与首次偏好、城市景点、推荐排程、正式行程、活动、路线、到访足迹、图文手账、媒体、安全、浏览器、智能对话和行李提醒。**本轮只编写和静态检查，没有执行任何业务测试、构建、数据库、浏览器、模型、地图或邮件调用。实际通过率尚未测量。**

## 1. test 和 main 如何并行

- `main` 继续维护软件实现；`test` 维护本文件夹的测试、契约及测试记录。
- 恢复分支时以 `main@54d659030009222d33461f0066cc31816c9efefa` 为共同基线。分支内保留完整工程，测试提交仅修改 `APP_Test/`。
- 运行测试时显式指定另一个目录中的 `main` 或教学版本，记录实际代码提交和文件哈希。不能把 test 分支内停留在旧版本的业务副本当成最新 main。
- 入口会拒绝测试与业务位于同一 Git 检出目录；可用独立 worktree，同一 Git 仓库的不同 worktree 允许并行。
- 不自动合并 test 到 main，不为提高通过率改 main，不根据当前分支名称猜测目标工程。

本轮只恢复和推送 `test`；`main` 不随本次测试代码提交更新。具体命令见 [并行维护与契约说明](docs/v2测试接入与变更.md)。

## 2. 课程中的 0% → 100%

按“先写测试 → 真实失败 Red → 最小实现 Green → 保持行为重构”的顺序推进。测试提交先于它驱动的后续实现提交，每次实现或改进都要对应失败用例。

当前 main 已有实现，不能把运行它的结果预写成初始 0%。若课程必须演示从零开发，另建可构建、接口可加载但没有目标业务的教学版本；本工程不会自动删代码、伪造失败或生成假实现。历史已完成代码也不能补造为测试之后才实现。

0% 和 100% 都须来自同一冻结集合的完整实测。依赖损坏、缺数据库、缺 Key、跳过或未执行不算有效初始业务 0%。

## 3. 架构与文件职责

```text
App_Test/
├── README.md                        # 架构、环境、执行和报告的统一说明
├── 测试计划.md                      # T0—T10 测试先行计划
├── package.json / package-lock.json  # 独立测试依赖
├── .env.example / .gitignore         # 配置模板与忽略规则
├── cases/
│   ├── app-core.v2.json              # 本轮冻结 286 个逻辑用例
│   ├── app-core.v1.json              # 原 222 项清单，保留历史
│   ├── tdd-core.v1.json              # 早期规划子集历史清单
│   ├── subject-baseline.json         # main 基线、分支职责和未执行状态
│   └── image-fixtures.json           # 合成 PNG/JPEG/WebP 图片
├── tests/
│   ├── tdd/                         # 地点、规则、方案、地图和模型基础用例
│   └── app/
│       ├── core.test.cjs             # 全集合唯一注册入口
│       ├── auth.cases.cjs            # 注册、登录与真实身份
│       ├── verification.cases.cjs    # 验证码和会话安全
│       ├── profile.cases.cjs         # 资料、偏好和首次引导
│       ├── trips.cases.cjs           # 草稿、确认、版本和事务
│       ├── activities.cases.cjs      # 行程活动与附加景点
│       ├── trip-state.cases.cjs      # 预约、住宿、行李和进度持久化
│       ├── visits.cases.cjs          # 实际到访
│       ├── footprints.cases.cjs      # 足迹地图与城市点亮
│       ├── journals.cases.cjs        # 纯文本随笔和归属
│       ├── media.cases.cjs           # 文件、权限、关联和补偿
│       ├── security.cases.cjs        # 公共权限与错误脱敏
│       ├── database.cases.cjs        # 迁移、并发和重启
│       ├── chat.cases.cjs            # 对话校验、适配和准确性
│       ├── reminders.cases.cjs       # 行李、提醒与日历
│       ├── ui.cases.cjs              # 实际页面和受控网络
│       ├── e2e.cases.cjs             # 两条真实端到端流程
│       ├── external.cases.cjs        # 真实外部服务专项
│       └── support/
│           ├── world.cjs            # 真实应用、认证、隔离数据库与文件
│           ├── browser.cjs          # 实际页面、受控 API 或真实代理、截图
│           └── frontend.cjs         # 目标前端纯 TS 函数的内存转译
├── scripts/
│   ├── app-run.cjs                   # 检查目标/阶段、执行完整集合和保存证据
│   ├── app-reporter.cjs              # 固定分母、逐项结果、脱敏与分类
│   ├── static-check.cjs              # 只解析语法/清单/路径，不执行测试
│   └── tdd-*.cjs                    # 保留的历史规划入口
├── docs/
│   ├── v2测试接入与变更.md
│   ├── 需求覆盖矩阵.md
│   └── 依据/20261130/                # 当前认证、活动和接口说明快照
└── reports/app/                      # 未来实际运行时才生成
```

```mermaid
flowchart TD
    A["test：冻结清单与测试代码"] --> B["app-run：显式选择独立 main/教学检出"]
    B --> C["core：核对并注册全部逻辑用例"]
    C --> D["真实模块 + 隔离 PostgreSQL + 真实 HTTP"]
    C --> E["真实 React + 可控 API 的交互测试"]
    C --> F["真实 React + 真实 API/认证/数据库端到端"]
    C --> G["实际适配器 + 可控地图/模型/POI 依赖"]
    C --> H["显式开启的真实外部调用"]
    C --> I["固定分母报告、命令行、截图与调用证据"]
```

Node.js 内置 `node:test`/`assert` 执行用例，Playwright 执行浏览器操作。支撑代码提供固定数据、时钟、隔离和依赖替身，不提供待验证的业务实现。

## 4. 覆盖内容、方法与数量

v2 保留 main 中原 222 个逻辑编号，增加 64 个，合计 **N=286**。原 v1 清单只作历史追踪；需要重现旧结果时使用对应旧提交，不把 v2 结果与旧分母直接比较。

| 范围                                                       |    数量 | 方法                                                       |
| ---------------------------------------------------------- | ------: | ---------------------------------------------------------- |
| 地点、输入、排程、方案、地图和模型核心 V/C/P/S/R/G/M/H     |     100 | 等价类、边界、固定种子性质、真 SQL、实际适配器             |
| 原身份、行程、到访、足迹、随笔、媒体、安全、数据库、UI/E2E |     117 | 真实 HTTP、事务故障、并发、隔离、实际浏览器                |
| 外部模型/高德/真实对话 EX                                  |       6 | 真实请求、prompt、原始回复、校验与证据                     |
| 验证码、退出、改密、找回和会话撤销 VERIFY                  |      12 | 实际验证码流程、用途/过期/单次消费、限频与真库             |
| 资料、偏好、首次引导与默认值 PROFILE                       |      10 | 边界、状态迁移、重启与用户隔离                             |
| 智能对话 CHAT                                              |      14 | 实际服务 + 本地 HTTP；角色、长度、超时、限频、归属、准确性 |
| 行程活动与追加/移除景点 ACT                                |      14 | 实际 HTTP/SQL/并发，只替换第三方 POI 解析                  |
| 行李与出行提醒 LUG                                         |       6 | 实际前端 TS、固定时钟、跨日、日历转义、季节规则            |
| 行程附加状态 STATE                                         |       7 | 实际 HTTP/SQL、部分更新、并发、重启、显式到访同步          |
| **合计**                                                   | **286** | 一个编号只计一次                                           |

其中 161 项依赖专用 PostgreSQL 测试库，24 项依赖浏览器，6 项是显式外部专项。参数矩阵和多条断言不会增加分母。

本地验证码模式只验证软件的校验和会话链路，不发送邮件/短信，不证明真实投递；普通对话测试用可控 HTTP 服务，EX06 才真正向模型发送中文 prompt。两类结果分别记录。

## 5. 先准备独立目标和环境

以下命令均未在本轮执行。Node.js 至少 22.12.0，测试依赖与被测工程依赖分别安装。

先检出 `test` 分支，然后建立独立的 main 工作目录（示例目标目录须尚未存在）：

```powershell
Set-Location F:\TPA\Travel-Planning-Assistant
git fetch origin
# 已有本地 test 时使用 git switch test；不存在时使用下面命令
# git switch --track origin/test
git worktree add --detach F:\TPA\Main_under_test origin/main
```

测试工具既可从仓库的 `APP_Test/` 使用，也可从本地交付目录使用。安装依赖、构建目标：

```powershell
Set-Location F:\TPA\Test_coding\App_Test
npm ci
$env:TPA_APP_SUBJECT_ROOT = 'F:\TPA\Main_under_test\travel-planner-v2-framework'
Set-Location $env:TPA_APP_SUBJECT_ROOT
npm ci
npm run build --workspace=@travel/api
```

浏览器在 Windows 默认使用 Edge。若使用 Playwright Chromium，在测试目录执行 `npx playwright install chromium` 并在配置中将 `TPA_BROWSER_CHANNEL` 留空。API/Vite 由测试自动使用随机端口启动和关闭；提醒纯函数在未来运行时用目标 TypeScript 内存转译，不改目标源文件或生成业务实现。

测试库继续使用服务器 Docker，账号需要创建 schema 和执行迁移权限，库名仅允许字母数字下划线并以 `_test` 结尾。每项创建随机 schema，关闭应用连接池后仅清理自己的 schema；媒体使用独立临时目录。

如仍使用此前服务器端口，在另一个终端建立并保持隧道：

```powershell
ssh -N -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -o ServerAliveCountMax=3 -L 127.0.0.1:55432:127.0.0.1:55432 -L 127.0.0.1:11434:127.0.0.1:11434 -p 22 ubuntu@120.53.94.209
```

不在测试代码或提交中保存服务器密码。真实 SMTP、短信服务与真实照片不参与默认自动化。

## 6. 配置与以后如何测试

```powershell
Set-Location F:\TPA\Test_coding\App_Test
Copy-Item .env.example .env
# 用编辑器填写专用测试库；完整外部专项还要显式启用模型与地图并配置凭据。
$env:TPA_APP_ENV_FILE = (Resolve-Path .env).Path
$env:TPA_APP_SUBJECT_ROOT = 'F:\TPA\Main_under_test\travel-planner-v2-framework'
npm test -- --phase T0
$LASTEXITCODE
```

`TPA_APP_ENV_FILE` 只读取测试库、模型、地图、外部调用开关和浏览器渠道的白名单变量，进程已有值优先。真实外部开关默认关闭，缺前提的 EX 项记阻塞，不会静默跳过后报 100%。

锁定精确被测提交时：

```powershell
$expected = git -C F:\TPA\Main_under_test rev-parse HEAD
npm test -- --phase T1 --expected-revision $expected
```

`--subject` 可代替目标环境变量；非 Git 教学工程额外传 `--revision '真实版本标识'`。`--expected-revision` 不一致会先报环境错误。

T0—T10 始终运行全部 286 项；阶段标签不筛选成功子集。每次修改业务后重新构建 API，再执行同一集合并保存结果。需要检查新的 main 提交时，新建独立 worktree 或在干净目标目录正常更新；不要重置仍有实现改动的教学目录。

```powershell
# 本轮允许且已使用的检查类型：不加载测试或业务模块
npm run check:static
```

旧 `test:planning` 只执行规划子集，不代表全软件完成。完整入口始终为 `npm test -- --phase Tn`。

## 7. 报告、命令行和截图

实际执行后才创建 `reports/app/<UTC时间戳>-<阶段>-<进程号>/`：

| 文件                                             | 含义                                                                                |
| ------------------------------------------------ | ----------------------------------------------------------------------------------- |
| `execution.json`                                 | 测试版本、目标/测试检出目录、实际提交、期望提交、命令、起止时间、源码/构建/测试哈希 |
| `console.txt`                                    | 脱敏控制台输出                                                                      |
| `app-results.json`                               | 286 项逐项状态、原因、耗时和固定分母统计                                            |
| `阶段结果.md`                                    | 阶段结果、通过率、阻塞和逐项明细                                                    |
| `screenshots/*.png`                              | 已进入浏览器的用例保存实际页面；未启动浏览器的项不会有截图                          |
| `http-requests.jsonl` / `browser-requests.jsonl` | 不含密码/token 的请求摘要                                                           |
| `real-model-prompt-response.jsonl`               | 原排列模型的 prompt、原始回复和方案证据                                             |
| `real-chat-prompt-response.jsonl`                | EX06 真实中文对话 prompt、原始回复和结果                                            |
| `real-amap.jsonl`                                | 真实地图结果                                                                        |

前置环境检查失败时可能尚未生成报告。报告和 `.env` 被 Git 忽略，阶段交付时审阅、归档真实材料。本次没有创建任何执行报告。

```text
通过率 = 实际通过的逻辑用例数 / 286 × 100%
```

退出码 0：完整集合通过；1：业务断言失败；2：环境/工具问题或存在阻塞、未执行；3：T0 实际已有通过项，应核对起点。只有 `validMeasurement=true` 才适合比较业务通过率。跳过、阻塞和未执行仍保留在分母。

## 8. 状态、限制与维护

当前是“代码已编写、静态检查、尚未实测”，不是功能验收结论。已有 main 的实现、已有历史报告与本轮 TDD 初始结果分别追踪。完整计划见 [测试计划](测试计划.md)，接入与版本变化见 [v2 说明](docs/v2测试接入与变更.md)，原主流程及新增覆盖见 [覆盖矩阵](docs/需求覆盖矩阵.md)。

真实邮件/短信投递、地图视觉与设备权限、长时间负载、部署与备份恢复仍需专项条件和实际证据，不以静态检查或自动化集合数量冒充。发现新需求/缺陷时先补失败测试、升级清单版本，再修改实现。
