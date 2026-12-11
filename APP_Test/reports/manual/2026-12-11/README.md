# Issue #46 测试执行与回归记录（2026-12-11）

本轮完成可执行测试和证据归档，**尚不满足全部发布验收条件，#46保持打开**。所有后续问题统一在 #46 评论中跟踪；不再拆分用例 issue。未修改业务代码，未部署、回滚或合并 main。

## 版本与环境

- 执行日期：2026-12-11，Asia/Shanghai；不是补造12/10历史结果。
- 本地被测代码：`main@fc527c8aa2e2db495224a3c8fbfe16d8ebc936f7`；测试工具：`test@3c1b9c21e0323f07f317e492e09a8e18147e375e`（286项）。
- 服务器：`http://120.53.94.209`；SSH确认current指向`/home/ubuntu/travel-planner/releases/20261211-sjy`。6个关键API编译文件、package.json、lockfile与本地main去CRLF后hash一致，但release未记录Git SHA，不能据此证明整个部署就是该commit。
- 最初本地前端5173连接服务器API，仅作接线观察；名称`local-*`的旧证据属于此阶段，**不算独立本地数据库验收**。
- 最终独立本地：`localhost:5173 → 127.0.0.1:3000 → 独立travel_planner_issue46_test随机schema`，通过SSH连接服务器Docker PostgreSQL；与线上业务数据独立。名称`isolated-local-*`才是此环境。28个迁移执行完成，末项`202612110003_trip_title_tags`，另导入北京测试目录。
- 实际浏览器：Edge158.0.4370.61、Chrome158.0.8127.108；新隔离context，1280×900与390×844。自动化浏览器观察/HTTP实测为本轮证据，不宣称人工人员逐项签字。
- 真实邮箱仅用于服务器SMTP注册，用户转交邮件验证码后注册201；报告不保存邮箱、密码、验证码、token。图片为测试工程合成PNG。

## P0冒烟

服务器14/14通过；独立本地11通过、3阻塞。跨环境合并：11通过、3阻塞。本地缺真实SMTP/高德配置未计为通过。

| ID | 场景 | 服务器 | 独立本地 | 说明 |
|---|---|---|---|---|
| SMK-01 | 首页刷新 | 通过 | 通过 | 服务器与独立本地均有证据。 |
| SMK-02 | health/ready | 通过 | 通过 | 服务器与独立本地均有证据。 |
| SMK-03 | 真实邮件注册 | 通过 | 阻塞 | 本地AUTH_DELIVERY_MODE=local，仅验证本地验证码流程，不证明真实SMTP。 |
| SMK-04 | 登录退出与刷新 | 通过 | 通过 | 服务器与独立本地均有证据。 |
| SMK-05 | 北京城市搜索 | 通过 | 阻塞 | 本地缺高德Web Service Key，城市标题可切换，推荐内容未走通。 |
| SMK-06 | 生成保存行程 | 通过 | 通过 | 服务器与独立本地均有证据。 |
| SMK-07 | 详情日期时间轴与地图 | 通过 | 阻塞 | 本地时间轴/切日可用，底图提示缺浏览器Key，不能算完整通过。 |
| SMK-08 | 草稿恢复 | 通过 | 通过 | 服务器与独立本地均有证据。 |
| SMK-09 | 全国34省 | 通过 | 通过 | 服务器与独立本地均有证据。 |
| SMK-10 | 浙江11市 | 通过 | 通过 | 服务器与独立本地均有证据。 |
| SMK-11 | 图文回忆上传及刷新 | 通过 | 通过 | 服务器与独立本地均有证据。 |
| SMK-12 | 昵称主题字体持久化 | 通过 | 通过 | 服务器与独立本地均有证据。 |
| SMK-13 | 390×844登录→行程→足迹 | 通过 | 通过 | 服务器与独立本地均有证据。 |
| SMK-14 | 强刷与重新登录 | 通过 | 通过 | 服务器与独立本地均有证据。 |

## 检查与自动化实测

| 项目 | 实际结果 |
|---|---|
| npm ci、lint、format:check、typecheck、build | 全部退出0；构建有bundle体积提示 |
| 工程npm test | API184 + Web110，共294通过，0失败/跳过 |
| main APP_Test静态检查 | 29个语法文件、222冻结用例、路径检查通过；未把静态检查算成222项业务通过 |
| test APP_Test静态检查 | 36个语法文件、286冻结用例、路径检查通过 |
| 286项首次缺数据库执行 | 110通过、9失败、167阻塞；后续已建立数据库并完整重跑 |
| 286项连接专用数据库完整执行 | **246通过、34失败、6阻塞、0未运行**；exit2、validMeasurement=false。原始失败不删除、不改分母 |
| EBUSY定向复测5项 | F07/VERIFY11/PROFILE05通过；E2E01转为重复景点选择器歧义失败；ACT05仍503。不能改写整轮统计 |
| health/ready | 服务器和本地均200；浙江geo接口两端200、11features |
| 服务器日志抽样 | 观察时最后2000条nginx access日志，5xx计数0；不代表整个发布历史无异常 |

## 问题与发布门禁

以下负责人为本轮执行/跟进人章学政（zhangxuezheng-zxz），并非替其他成员承诺修复。所有条目在 #46 内跟踪。

| 编号/级别 | 影响、复现与当前结论 | 退出条件 |
|---|---|---|
| B01 / P1环境阻塞 | 独立本地缺SMTP、浏览器地图Key和服务端地图Key，SMK03/05/07不完整；正文定位HTTP限制继续保留 | 补齐私有配置后复测3项 |
| R01 / P1回归门禁 | C05–09/H02受当前迁移自带目录影响（C05实际21、旧夹具期望2）；E2E01/02同名良渚博物院匹配两项。先隔离夹具和明确选择器，不当作产品越权 | 对齐夹具后复测 |
| R02 / P1回归门禁 | P07/08/11/15/16/19、M09/10、T01、UI17涉及日程分布、提示文案、scheduleMode新增字段及全国地图已不依赖高德SDK的旧断言差异。部分是明显旧契约，算法项仍需逐项确认 | 分清预期变更/缺陷并复测；不为绿灯改业务 |
| R03 / P1待复核 | ACT03–13多数503，新增TripLogisticsService依赖路线，而旧夹具仅替换POI解析；ACT05复测503。缺真实地图配置不能直接断言线上活动已坏，也不能当作通过 | 配置真实路线或完整隔离依赖后验证业务 |
| R04 / P1待复核 | PROFILE02新行程偏好actual=[]；需明确API与前端默认值职责；VERIFY12错误计数6与期望5不同 | 契约/安全边界复核并复测 |
| R05 / P2测试基础设施 | 完整执行中F07/E2E01/VERIFY11/PROFILE05/ACT05写http-requests.jsonl遇Windows EBUSY；3项定向通过，另2项暴露其他失败 | 修复证据写入竞争后再整轮测量 |
| P01 / P2性能 | 刷新进入助手，一轮中相同完整城市目录URL每页4次、users/me2次；不是把分页误算重复。接口均200，10分钟未卡住 | 合并并发读取/缓存后对比请求数 |
| P02 / P2交互或手册差异 | 点击快捷提问仅填入输入框，55秒无POST/chat；源码HomeChatPanel快捷按钮仅setInput，与手册HOME04点击即发送不一致 | 确认产品约定，修复或更新手册后复测 |
| B02 / 发布版本阻塞 | 实际release为12/11-sjy，未找到可验证的12/10发布commit；无权把历史日期回归补成通过 | #34给出发布SHA/构建清单，再锁SHA做P0 |

## 主流程、权限、异常、性能清单

扩展33项按完整描述统计：{'部分验证': 20, '通过': 9, '失败待复核': 4}。部分验证保留未覆盖子步骤，不等同通过；全47项合并统计：{'通过': 20, '阻塞': 3, '部分验证': 20, '失败待复核': 4}。

| ID | 结论 | 实际结果/未测子项 |
|---|---|---|
| AUTH-01 | 部分验证 | 服务器真实注册成功；A/VERIFY覆盖异常；未逐项在真实SMTP环境复核全部边界。 |
| AUTH-02 | 通过 | server-chrome-auth 与 isolated-local-chrome-auth：正确登录；错误密码/不存在账号均401且响应一致；退出旧token401。 |
| AUTH-03 | 部分验证 | VERIFY自动化覆盖找回与会话撤销；未重置真实服务器账号密码以演示全链路。 |
| AUTH-04 | 部分验证 | T22、U07、SEC/STATE跨用户真库检查；服务器未创建第二个真实邮箱身份。 |
| HOME-01 | 部分验证 | 北京中文搜索真实通过；HTTP定位为已知限制；拼音和真实允许/拒绝定位未全部执行。 |
| HOME-02 | 部分验证 | 服务器北京返回73个地点；分类/范围全部组合未逐一实测。 |
| HOME-03 | 部分验证 | 真实AI回答北京步行景点；导入行程问答未单独实测；CHAT14项通过。 |
| HOME-04 | 失败待复核 | 点击快捷提问只填入输入框，等待55秒无POST/chat；与手册要求点击即发送不一致。需确认交互或更新手册，不改业务绕过。 |
| TRIP-01 | 部分验证 | 北京2日游生成、保存、刷新读回；UI03等覆盖日期；倒序/30天边界未全部手工复核。 |
| TRIP-02 | 部分验证 | 草稿日期/景点刷新恢复；真库T系列验证revision和删除；多页面手工并发未执行。 |
| TRIP-03 | 部分验证 | 服务器两日期时间轴与高德底图可读，20次切日；手工改时长/排序取消未全部执行。 |
| TRIP-04 | 失败待复核 | ACT03–13部分返回503；当前测试只替换POI，新增TripLogisticsService还需路线依赖。住宿/打包持久化STATE通过；禁止据此认定生产活动一定失败。 |
| TRIP-05 | 部分验证 | STATE07和T24覆盖关联幂等及删除不影响到访；完整出游模式主观体验未单独执行。 |
| TRIP-06 | 部分验证 | 列表查看、创建、继续编辑入口已用；改名/删除每个入口未逐一手工复核。 |
| FOOT-01 | 部分验证 | 全国34省和5轮往返通过；缩放/拖拽/南海开关未全部复核。 |
| FOOT-02 | 部分验证 | 浙江11市、四川21市各5次、返回全国与geo接口通过；断网地图重试尚未完整复核。 |
| FOOT-03 | 部分验证 | 图文足迹新增及刷新、真库F/D筛选和删除；UI编辑/年份/地点全组合未全测。 |
| FOOT-04 | 部分验证 | 合成PNG上传后刷新读取通过；真库U系列授权限制通过；超大图前端反馈未单独实测。 |
| PROFILE-01 | 失败待复核 | 昵称/常住城市/简介持久化通过；PROFILE02创建行程默认偏好断言为[]，需对齐前端继承与API契约。 |
| PROFILE-02 | 部分验证 | 退出旧会话401；VERIFY11复测通过；VERIFY12计数6与预期5不同，待复核。 |
| PROFILE-03 | 部分验证 | 主题blue与字体18刷新保留；帮助/关于/通知全部开关未逐一执行。 |
| ERR-01 | 通过 | 浏览器离线保存草稿：提示无法连接，日期输入保留；恢复联网。 |
| ERR-02 | 通过 | 过期expiresAt刷新后回登录。 |
| ERR-03 | 通过 | 访问不存在的行程返回404。 |
| ERR-04 | 部分验证 | UI10受控网络重复点击抑制通过；真实保存双击未单独执行。 |
| ERR-05 | 部分验证 | 创建深链接、保存跳列表与刷新草稿已测；完整前进后退组合未测。 |
| ERR-06 | 通过 | 服务器Edge、本地Chrome的1280与390三页均scrollWidth=clientWidth；已等待资料加载后截图。 |
| ERR-07 | 通过 | 实际Edge158.0.4370.61与Chrome158.0.8127.108，全新隔离browser context，无复用浏览器用户资料。 |
| ERR-08 | 通过 | 延迟行程接口1200ms，显示读取中后恢复列表。 |
| PERF-01 | 失败待复核 | 同一完整GET URL重复：城市目录每页4次，用户资料2次。已排除不同分页URL误算。 |
| PERF-02 | 通过 | 20次切日最大517ms；611731ms连续操作30轮，最大单轮350ms，pageerror=0。 |
| PERF-03 | 通过 | 浙江/四川各5次往返：浙江11市、四川21市；单向64–265ms。 |
| PERF-04 | 部分验证 | 合成PNG真实上传成功；大图片压缩/进度/失败重试未单独执行。 |

## 证据索引与复现

- [286项逐条原始结果](evidence/app-v2-app-results.json)、[执行元数据](evidence/app-v2-execution.json)、[原始阶段报告](evidence/app-v2-阶段结果.md)、[定向复测](evidence/transient-retest.log)。
- [真实注册状态](evidence/real-registration.json)、[服务器核心](evidence/server-chrome-core.json)、[服务器创建保存](evidence/server-msedge-create.json)、[服务器草稿](evidence/server-msedge-draft.json)、[服务器回忆](evidence/server-msedge-memory.json)、[登录退出](evidence/server-chrome-auth.json)。
- [独立本地核心](evidence/isolated-local-chrome-core.json)、[独立本地创建](evidence/isolated-local-chrome-create.json)、[独立本地回忆](evidence/isolated-local-chrome-memory.json)、[独立本地认证](evidence/isolated-local-chrome-auth.json)。
- [两端健康与省级API](evidence/http-final.json)、[版本指纹](evidence/release-fingerprint.json)、[日志计数](evidence/server-log-summary.json)。
- [异常网络](evidence/server-chrome-errors.json)、[真实性能数据](evidence/server-msedge-performance.json)、[10分钟记录](evidence/server-msedge-soak.json)、[服务器布局](evidence/server-msedge-layout.json)、[本地布局](evidence/isolated-local-chrome-layout.json)。
- 截图与JSON中的screenshot字段同名，放在本目录screenshots/；失败自动化用例保留在原始逐项结果，不因测试工具定位器修正而冒充产品修复。脚本checks是其具体断言，最终验收以本报告的完整用例结论为准（例如本地SMK07时间轴断言通过，但缺地图Key仍阻塞）。
- [浏览器执行脚本](browser-smoke.cjs)：在APP_Test安装锁定依赖，`TPA_MANUAL_AUTH_FILE`指定私有JSON（email/password/session），`node reports/manual/2026-12-11/browser-smoke.cjs http://120.53.94.209 chrome core`。缺配置时不要硬跑或把阻塞改成通过。
- 完整自动化命令：在test分支APP_Test，设置独立main绝对路径为TPA_APP_SUBJECT_ROOT，专用_test私有配置路径为TPA_APP_ENV_FILE，执行`npm test -- --phase T10 --expected-revision fc527c8aa2e2db495224a3c8fbfe16d8ebc936f7`。T10仅为本次回归标签，不伪造从0到100的TDD历史。
- 外部专项EX01–06未开启TPA_APP_REAL_MODEL/TPA_APP_REAL_AMAP，按原始报告阻塞；真实服务器AI普通问答有单独证据，不能替代这些专项。

## 验收勾选建议

- [ ] 跨环境P0全部通过：本地3项阻塞。
- [x] 核心流程至少各一次：服务器真实注册、登录、创建保存读取、全国省级地图、图文回忆、资料完成。
- [x] 服务器和本地各有记录，服务器刷新重新登录正常。
- [ ] 无未关闭P0且P1已闭环：34个原始回归失败仍需复核，不能给无条件发布结论。
- [x] 测试报告归档。
- [ ] 锁定12/10发布commit的P0回归：缺对应SHA，实际仅验12/11release。
