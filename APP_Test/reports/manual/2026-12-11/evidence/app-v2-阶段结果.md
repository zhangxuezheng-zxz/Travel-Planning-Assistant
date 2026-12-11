# 全软件 TDD T10 实测结果

版本：fc527c8aa2e2db495224a3c8fbfe16d8ebc936f7；工作区有未提交修改：false。

用例集：app-core.v2；总数：286。

通过 246；失败 34；阻塞 6；未执行 0。

通过率：86.01%；有效业务测量：false。

结论：incomplete-or-environment-blocked。0% 和 100% 均须以真实完整执行为依据。

| ID | 用例 | 状态 | 原因 |
| --- | --- | --- | --- |
| V01 | 合法输入规范化主题且保留选择顺序 | passed |  |
| V02 | 同日行程包含首尾并返回一个日期 | passed |  |
| V03 | 闰日及跨月跨年日历递增正确 | passed |  |
| V04 | 不存在及非标准格式的日期被拒绝 | passed |  |
| V05 | 倒置日期范围被拒绝 | passed |  |
| V06 | 日期范围30天接受31天拒绝 | passed |  |
| V07 | 1900和2100边界接受范围外拒绝 | passed |  |
| V08 | UUID大小写规范化与非法格式拒绝 | passed |  |
| V09 | 一个景点接受空选择拒绝 | passed |  |
| V10 | 120个不同景点接受121个拒绝 | passed |  |
| V11 | 重复及规范化后重复景点被拒绝 | passed |  |
| V12 | 主题枚举去重排序且未知主题拒绝 | passed |  |
| V13 | 主题数组类型与20项上限正确 | passed |  |
| V14 | 三种节奏接受未知节奏拒绝 | passed |  |
| V15 | 三交通方式接受未知交通拒绝 | passed |  |
| V16 | 客户端ownerId及任意prompt未知字段被拒绝 | passed |  |
| V17 | 仅接受GCJ-02坐标系 | passed |  |
| V18 | 经纬度极值接受越界非有限数和字符串拒绝 | passed |  |
| V19 | 分页默认值合法上界和非法数值 | passed |  |
| V20 | 多值查询与错误类型拒绝且输入对象不可变 | passed |  |
| C01 | 真实目录按省市层级筛选 | passed |  |
| C02 | 城市按父省筛选且不匹配父级返回空 | passed |  |
| C03 | 目的地关键词和空结果分页结构 | passed |  |
| C04 | 未知城市和省份不能用作景点查询城市 | passed |  |
| C05 | 景点查询只返回选定城市 | failed | Expected values to be strictly equal:  21 !== 2  |
| C06 | 景点中文关键词与类别组合过滤 | failed | Expected values to be strictly equal:  3 !== 1  |
| C07 | 主题匹配排序同分ID稳定且不排除未命中景点 | failed | Expected values to be strictly deep-equal: + actual - expected    [     '30000000-0000-4000-8000-000000000001',     '30000000-0000-4000-8000-000000000002', +   '85873fdc-34f4-5b4e-9ad9-07826e47d65f', +   'e6a08b7d-903e-532b-aa24-2a681d9dbd93', +   'f23b3a0d-a18e-5f20-b593-b5f76fbbfe55', +   '024b1937-16e1-5bd0-afe5-75d20b439ffe', +   '125a17db-0096-55b1-b75c-33c9d650480e', +   '24a45f0f-9545-57d5-a5c3-a322a29b01d6', +   '25f6f6fc-d4df-5223-9b10-0fdbef8540ca',     '30000000-0000-4000-8000-000000000003', +   '375d4ab9-9d30-5ed6-bfc6-3f9fa26f48c8', +   '38bcae05-b2dc-5432-b2c7-f67441702d74', +   '3f51acfe-a17f-51ba-8eb8-3ae2414a334f', +   '5eddf4f7-8b19-54c6-9d46-d760fef095c8', +   '63b4f43a-1bd8-5f7b-a049-7fd1a3e27df9', +   '6e343a4c-285b-59d2-8b0c-916122a9ae5d', +   '964ef442-7728-5292-8ddf-8b0534b97017', +   '98339444-96ac-56d2-bfbd-8ec15305d146', +   'a216b47a-a6b8-51c6-bfb1-d2b80158fd50', +   'a35a395d-f8bf-576e-907b-ffc07d1ac874'   ]  |
| C08 | 类别过滤与主题排序先于分页 | failed | Expected values to be strictly equal:  18 !== 2  |
| C09 | 空页仍保留筛选后的真实总数 | failed | Expected values to be strictly equal:  18 !== 2  |
| C10 | 详情字段完整有效未知UUID返回404 | passed |  |
| C11 | SQL注入字符串按字面量处理且目录未变 | passed |  |
| C12 | 批量查询保留选择顺序并拒绝未知跨城景点 | passed |  |
| P01 | 两天三景点基准日程完整合法 | passed |  |
| P02 | relaxed日上限为两个景点 | passed |  |
| P03 | standard日上限为三个景点 | passed |  |
| P04 | intensive日上限为四个景点 | passed |  |
| P05 | 三节奏首站开始时间符合契约 | passed |  |
| P06 | 所有站点结束时间均在当日预算内 | passed |  |
| P07 | 站间交通分钟实际计入日程 | failed | Cannot read properties of undefined (reading 'travelMinutesFromPrevious') |
| P08 | 三节奏的休息分钟计入第二站开始时间 | failed | Cannot read properties of undefined (reading 'startTime') |
| P09 | 游玩交通休息恰好用尽预算仍可安排 | passed |  |
| P10 | 时间预算多一分钟不可强行塞入 | passed |  |
| P11 | 首站交通为零且不冒充已核实出发段 | failed | The input did not match the regular expression /未包含.*首站.*交通/. Input:  '匹配主题：nature；未设置酒店时，首站出发交通待补。'  |
| P12 | 固定种子组合不重复不捏造不丢失景点 | passed |  |
| P13 | 已安排和未安排集合互斥且并集等于选择 | passed |  |
| P14 | 未安排景点返回ID与明确警告 | passed |  |
| P15 | 过长景点不会阻塞后面的可安排项 | failed | Expected values to be strictly deep-equal: + actual - expected  + [] - [ -   '30000000-0000-4000-8000-000000000002', -   '30000000-0000-4000-8000-000000000003' - ]  |
| P16 | 所有日期含空日保留且每日位置从零连续 | failed | Expected values to be strictly deep-equal: + actual - expected    [ +   1, +   1, -   2,     0, -   0   ]  |
| P17 | 未核实开放时间时明确返回警告 | passed |  |
| P18 | 相同依赖下结果确定且不修改输入数据 | passed |  |
| P19 | 缺失路线但有日期可改日并给出警告 | failed | The expression evaluated to a falsy value:    assert.ok(  |
| P20 | 必要路线未知时503而不是假称确定排不下 | passed |  |
| P21 | 120景点30天密集节奏全部覆盖且预算有效 | passed |  |
| P22 | 日程验证拒绝重叠遗漏重复非法时间位置和伪造ID | passed |  |
| S01 | 初始库向前升级且已应用迁移不重复执行 | passed |  |
| S02 | 种子幂等不创建用户且保留人工景点 | passed |  |
| S03 | 重新生成独立方案ID且保存规范化输入快照 | passed |  |
| S04 | 固定生成时间30分钟有效期和毫秒到期边界 | passed |  |
| S05 | 所有者读取到完整原方案 | passed |  |
| S06 | 未知与他人方案均404且不暴露内容 | passed |  |
| S07 | 修改生成响应或读取副本不影响保存方案 | passed |  |
| S08 | 真实应用连接池重启后仍读同一保存方案 | passed |  |
| S09 | 无效输入和缺失必要路线均不向真实库写方案 | passed |  |
| S10 | 真实插入异常通用500且没有部分方案 | passed |  |
| S11 | 种子失败整体回滚且外键和所有者级联生效 | passed |  |
| S12 | 生成推荐只保存Proposal不写正式Trip | passed |  |
| R01 | 步行请求路径坐标和cost参数正确 | passed |  |
| R02 | 驾车请求路径和耗时解析正确 | passed |  |
| R03 | 公交使用citycode并可从两点逆地理分别取得 | passed |  |
| R04 | 路线秒数向上取整为正整数分钟 | passed |  |
| R05 | 空路径和无效耗时永不转换成成功路线 | passed |  |
| R06 | HTTP业务状态和损坏JSON均导致受控失败 | passed |  |
| R07 | 地图超时取消及总生成截止有效且不保存 | passed |  |
| R08 | 无Key近距离步行采用明确警告的合理估算 | passed |  |
| R09 | 无Key驾车公交和远距离步行均不伪造路线 | passed |  |
| R10 | 有向路线复用且调用预算耗尽不保存不可靠方案 | passed |  |
| G01 | 逆地理采用供应商返回的有效地点描述 | passed |  |
| G02 | 登记区县映射平台城市及城市级adcode | passed |  |
| G03 | 未登记区县不按前缀猜城市 | passed |  |
| G04 | city为空数组但地址有效仍可完成解析 | passed |  |
| G05 | 缺Key无名称及业务错误不能伪造地点 | passed |  |
| G06 | GPS转换发送源坐标并校验实际返回坐标 | passed |  |
| M01 | 关闭模型不调用网络且规则方案仍完整 | passed |  |
| M02 | 模型启用缺配置或不安全地址启动前拒绝 | passed |  |
| M03 | 实际模型请求含严格Schema与完整选择数量 | passed |  |
| M04 | 模型完整原景点排列可被采用为候选 | passed |  |
| M05 | 漏项重复编造景点与额外字段被拒绝 | passed |  |
| M06 | 非法JSON空内容拒绝和截断被拒绝 | passed |  |
| M07 | HTTP网络和超时均回退且不泄漏供应商信息 | passed |  |
| M08 | 模型候选必须用实际路线重新计算预算 | passed |  |
| M09 | 只有真实改善才采用且输入快照保留原顺序 | failed | Expected values to be strictly equal: + actual - expected  + 'rule' - 'llm-assisted'  |
| M10 | 候选路线失败或非法建议回退时基线方案仍可保存 | failed | The expression evaluated to a falsy value:    assert.ok(result.warnings.some((w) => w.code === "MODEL_FALLBACK"))  |
| H01 | 目的地HTTP筛选分页和校验错误符合契约 | passed |  |
| H02 | 景点HTTP组合筛选主题排序和空页总数 | failed | Expected values to be strictly equal:  18 !== 2  |
| H03 | 景点详情HTTP完整资源与400和404 | passed |  |
| H04 | 路线HTTP来源警告和200及400及503正确 | passed |  |
| H05 | 逆地理HTTP明确城市空值和异常契约 | passed |  |
| H06 | 推荐HTTP生成完整方案且拒绝伪造所有者 | passed |  |
| H07 | 生产B身份默认拒绝匿名伪造和自报身份 | passed |  |
| H08 | HTTP错误有code和message且未知SQL异常不泄漏 | passed |  |
| A01 | 注册返回用户且不泄露密码或哈希 | passed |  |
| A02 | 已消费的注册验证码不能重用且不新增账号 | passed |  |
| A03 | 注册拒绝无效邮箱缺字段和未知所有者字段 | passed |  |
| A04 | 真实注册后登录获得令牌并读取本人资料 | passed |  |
| A05 | 错误密码与不存在账号均不签发令牌 | passed |  |
| A06 | 当前用户接口拒绝匿名随机及篡改令牌 | passed |  |
| A07 | 两用户令牌和私人行程互相隔离 | passed |  |
| A08 | 修改本人昵称持久化且不影响另一用户 | passed |  |
| A09 | 资料更新拒绝自报ID邮箱及未知字段 | passed |  |
| A10 | 数据库用户记录不包含明文注册密码 | passed |  |
| A11 | 同一验证码并发注册仅成功一次且不新增重复账号 | passed |  |
| A12 | 登录请求拒绝缺字段及未知身份字段 | passed |  |
| A13 | 真实签发令牌到期后必须重新登录 | passed |  |
| T01 | 新建草稿默认字段完整且revision为1 | failed | Expected values to be strictly deep-equal: + actual - expected    {     cityId: '20000000-0000-4000-8000-000000000002',     endDate: null,     pace: 'standard', +   scheduleMode: 'auto',     selectedPlaceIds: [],     startDate: null,     themes: [],     transportMode: 'walking'   }  |
| T02 | 本人行程列表分页不包含另一用户行程 | passed |  |
| T03 | 草稿条件选择与顺序保存后重新读取一致 | passed |  |
| T04 | 日期必须成对提交且拒绝倒置不存在及超30天 | passed |  |
| T05 | 草稿允许同日及成对空日期并规范化主题 | passed |  |
| T06 | 选择拒绝重复未知及跨城景点且保持草稿 | passed |  |
| T07 | PATCH不能绕过选择接口修改selectedPlaceIds或所有者 | passed |  |
| T08 | 版本冲突不覆盖最新行程 | passed |  |
| T09 | 相同revision并发修改只有一个提交成功 | passed |  |
| T10 | 生成推荐不会提前修改正式行程 | passed |  |
| T11 | 确认本人有效方案一次性保存planned日程 | passed |  |
| T12 | 修改草稿后拒绝确认旧输入快照且不写日程 | passed |  |
| T13 | 本人过期方案返回410且草稿不变 | passed |  |
| T14 | 他人方案即使过期也只返回404 | passed |  |
| T15 | 未安排项非空的方案拒绝确认且无部分写入 | passed |  |
| T16 | planned修改规划条件须确认重置且只增加一次版本 | passed |  |
| T17 | planned仅改标题保留既有安排 | passed |  |
| T18 | planned选择变化须显式重置并清空日程 | passed |  |
| T19 | 手动换日保持景点集合和position并持久化 | passed |  |
| T20 | 手动日程拒绝漏项重复重叠和范围外日期 | passed |  |
| T21 | 草稿不能直接写日程且planned不能再次确认覆盖 | passed |  |
| T22 | 他人行程的读改选择确认和删除均返回404 | passed |  |
| T23 | 确认第二条日程写入失败时整个事务回滚 | passed |  |
| T24 | 删除行程保护revision且不删除独立到访手账 | passed |  |
| D01 | 目录景点到访由服务端确认城市与GCJ02坐标 | passed |  |
| D02 | 自定义地点无法确认城市时保留标记不伪造城市 | passed |  |
| D03 | 拒绝未来到访日期及不存在日期且没有新增标记 | passed |  |
| D04 | 同一地点不同日期支持多次到访而不自动去重 | passed |  |
| D05 | 修改到访日期和名称后重新聚合得到新值 | passed |  |
| D06 | 到访更新拒绝更换地点城市坐标及自报身份 | passed |  |
| D07 | 删除到访同时删除相关随笔并移除标记 | passed |  |
| D08 | 他人到访不能更新删除或关联随笔 | passed |  |
| D09 | 手动地点拒绝非法坐标及未转换WGS84 | passed |  |
| D10 | 客户端不能指定城市adcode或其他用户所有者 | passed |  |
| F01 | 有正式计划但没有真实到访时地图不点亮 | passed |  |
| F02 | 同城两次到访逐条删除使计数2到1到0 | passed |  |
| F03 | 年份过滤的标记与城市计数使用同一集合 | passed |  |
| F04 | 省份与年份组合筛选保留所属城市及空结果 | passed |  |
| F05 | 未知城市只形成地点标记而不形成点亮城市 | passed |  |
| F06 | 地图聚合返回全部标记而非默认20条分页 | passed |  |
| F07 | 地图拒绝非法年份、省份编码和位置标记参数 | failed | EBUSY: resource busy or locked, open 'F:\TPA\test-restore-20261130\APP_Test\reports\app\20261211122210993-T10-68676\http-requests.jsonl' |
| F08 | 足迹聚合始终只包含当前用户到访 | passed |  |
| J01 | 创建随笔后详情与列表可以完整读回 | passed |  |
| J02 | 同一次到访支持多篇独立随笔 | passed |  |
| J03 | 修改标题正文后重新读取一致 | passed |  |
| J04 | 删除随笔保留到访与点亮且其他随笔仍存在 | passed |  |
| J05 | 随笔按到访城市年份及分页正确过滤 | passed |  |
| J06 | 纯文本正文中的HTML和脚本原样保存 | passed |  |
| J07 | 他人随笔的读取更新和删除均返回404 | passed |  |
| J08 | 不存在或他人的到访不能用来创建随笔 | passed |  |
| J09 | 随笔不能更换到访所有者或写入未知字段 | passed |  |
| J10 | 随笔创建数据库故障不留下部分记录或图片关联 | passed |  |
| U01 | 真实PNGJPEGWebP上传后授权读取字节与类型正确 | passed |  |
| U02 | 10MiB边界图片允许上传且大小准确 | passed |  |
| U03 | 超过10MiB一个字节拒绝且不创建可见随笔 | passed |  |
| U04 | 扩展名和MIME伪装不能把HTML当成图片 | passed |  |
| U05 | SVG和GIF等非约定实际图片类型拒绝 | passed |  |
| U06 | 上传必须使用单个file字段且拒绝空表单 | passed |  |
| U07 | 私人图片的匿名及跨用户读取删除均拒绝 | passed |  |
| U08 | 仍被随笔引用的图片不能直接删除 | passed |  |
| U09 | 一篇最多9张且拒绝重复图片ID而不留下关联 | passed |  |
| U10 | 他人图片不能用于创建或替换本人随笔关联 | passed |  |
| U11 | 图片顺序完整替换且解除关联后可以重新关联 | passed |  |
| U12 | 上传写文件后数据库失败会补偿删除新文件 | passed |  |
| U13 | 媒体元数据不包含服务器存储路径且文件名不能越界 | passed |  |
| U14 | 并发关联同一图片只有一篇随笔可以成功 | passed |  |
| U15 | 未关联图片删除后无法再次读取 | passed |  |
| SEC01 | 所有业务领域匿名与伪造令牌都返回401 | passed |  |
| SEC02 | 客户端自报身份请求头不能充当登录 | passed |  |
| SEC03 | 行程搜索和标题中的SQL语句只作为数据保存 | passed |  |
| SEC04 | 未知私人UUID与他人资源返回同样404错误类别 | passed |  |
| SEC05 | 数据库异常对外只返回通用错误而不泄露SQL堆栈 | passed |  |
| SEC06 | 图片私有读取接口拒绝URL查询令牌认证 | passed |  |
| SEC07 | 畸形UUID与分页非法类型返回400且不改变私人数据 | passed |  |
| SEC08 | 来源不在白名单时不返回允许跨域来源 | passed |  |
| DB01 | 空测试schema可完整迁移出所有软件业务表 | passed |  |
| DB02 | 旧基础schema向前升级且重复迁移种子幂等 | passed |  |
| DB03 | 重启真实应用后行程到访随笔和图片仍然可读 | passed |  |
| DB04 | 同时确认同一草稿只提交一次且日程无重复 | passed |  |
| DB05 | 重启后真实账号可重新登录且健康就绪接口可用 | passed |  |
| UI01 | 验证码注册提交约定字段并进入已登录页面 | passed |  |
| UI02 | 空行程显示空状态而不是网络错误 | passed |  |
| UI03 | 非法日期在前端阻止生成并保留用户输入 | passed |  |
| UI04 | 保存失败保留表单并停留当前步骤允许重试 | passed |  |
| UI05 | 推荐预览展示估算与开放时间未核实警告 | passed |  |
| UI06 | 存在未安排景点时展示名单并禁用完整确认 | passed |  |
| UI07 | 409冲突提示重新载入且不自动覆盖服务器版本 | passed |  |
| UI08 | 方案过期保留条件并提供重新生成入口 | passed |  |
| UI09 | 401保存失败引导登录而不是展示空行程 | passed |  |
| UI10 | 确认请求进行中禁用按钮并抑制重复点击 | passed |  |
| UI11 | 景点搜索后返回的旧请求不能覆盖新关键词结果 | passed |  |
| UI12 | 图片上传失败保留正文与其余编辑内容 | passed |  |
| UI13 | 手账纯文本展示不执行正文中的HTML脚本 | passed |  |
| UI14 | 私人图片使用Bearer请求和Blob展示且URL不含token | passed |  |
| UI15 | 390像素手机规划编辑页无横向溢出与运行错误 | passed |  |
| UI16 | 1280像素足迹页面展示标记点亮与随笔入口 | passed |  |
| UI17 | 地图SDK加载失败仍可读取手账文字列表 | failed | expect(locator).toBeVisible() failed  Locator: locator('.atlas-panel').getByRole('alert') Expected: visible Timeout: 5000ms Error: element(s) not found  Call log:   - Expect "toBeVisible" locator('.atlas-panel').getByRole('alert') with timeout 5000ms   - waiting for locator('.atlas-panel').getByRole('alert')  |
| UI18 | 更换城市前确认清空旧景点且采用服务器新状态 | passed |  |
| UI19 | 刷新重新登录后从服务器恢复草稿日期与选择 | passed |  |
| UI20 | 确认仅提交proposalId和expectedRevision不提交可信日程JSON | passed |  |
| E2E01 | 1280像素真实登录到规划确认保存刷新全流程 | failed | EBUSY: resource busy or locked, open 'F:\TPA\test-restore-20261130\APP_Test\reports\app\20261211122210993-T10-68676\http-requests.jsonl' |
| E2E02 | 390像素真实登录到规划确认保存刷新全流程 | failed | locator.click: Error: strict mode violation: getByRole('button', { name: /^良渚博物院 .*＋$/ }) resolved to 2 elements:     1) <button aria-pressed="false">…</button> aka getByRole('button', { name: '良渚博物院 杭州市余杭区良渚街道美丽洲路1号（游客中心） ＋' })     2) <button aria-pressed="false">…</button> aka getByRole('button', { name: '良渚博物院 详细地址待核实 ＋' })  Call log: [2m  - waiting for getByRole('button', { name: /^良渚博物院 .*＋$/ })[22m  |
| E2E03 | 1280像素真实到访点亮图文上传与刷新全流程 | passed |  |
| E2E04 | 390像素真实到访点亮图文上传与刷新全流程 | passed |  |
| EX01 | 真实开源兼容模型接收prompt并返回完整有效景点排列 | blocked | BLOCKED: 真实模型专项需显式配置 TPA_APP_REAL_MODEL=1 |
| EX02 | 真实模型建议经过实际推荐编排并形成可读取方案 | blocked | BLOCKED: 真实模型专项需显式配置 TPA_APP_REAL_MODEL=1 |
| EX03 | 真实高德步行驾车公交均返回有效路线分钟 | blocked | BLOCKED: 真实高德专项需 TPA_APP_REAL_AMAP=1 和服务端 Key |
| EX04 | 真实高德逆地理地点经目录映射为杭州城市 | blocked | BLOCKED: 真实高德专项需 TPA_APP_REAL_AMAP=1 和服务端 Key |
| EX05 | 真实GPS转换返回供应商GCJ02坐标 | blocked | BLOCKED: 真实高德专项需 TPA_APP_REAL_AMAP=1 和服务端 Key |
| VERIFY01 | 验证码注册成功后邮箱已验证且凭据不出现在用户响应中 | passed |  |
| VERIFY02 | 缺少验证码不能注册且不会新增账号 | passed |  |
| VERIFY03 | 错误验证码失败后同一个有效验证码仍可完成注册 | passed |  |
| VERIFY04 | 同一验证码并发提交只有一次能被消费 | passed |  |
| VERIFY05 | 注册用途验证码不能用于重置密码 | passed |  |
| VERIFY06 | 过期验证码被拒绝且账号不被创建 | passed |  |
| VERIFY07 | 六十秒内重发验证码被限流而不覆盖原验证码 | passed |  |
| VERIFY08 | 退出登录撤销服务器会话且重复退出成功 | passed |  |
| VERIFY09 | 修改密码撤销本人全部会话并拒绝旧密码 | passed |  |
| VERIFY10 | 忘记密码通过真实验证码重置并撤销旧会话 | passed |  |
| VERIFY11 | 更换联系方式需要原密码且错误密码不修改账号 | failed | EBUSY: resource busy or locked, open 'F:\TPA\test-restore-20261130\APP_Test\reports\app\20261211122210993-T10-68676\http-requests.jsonl' |
| VERIFY12 | 验证码错误次数在事务失败后仍被持久化 | failed | Expected values to be strictly equal:  6 !== 5  |
| PROFILE01 | 简介常住城市和旅行偏好完整保存并重新读取 | passed |  |
| PROFILE02 | 新行程继承本人旅行偏好而不更改已有行程 | failed | Expected values to be strictly deep-equal: + actual - expected  + [] - [ -   'nature', -   'history' - ]  |
| PROFILE03 | 每日预算接受1和100000边界及null | passed |  |
| PROFILE04 | 非法预算重复主题和枚举不更新资料 | passed |  |
| PROFILE05 | 新注册用户需要偏好引导且完成状态会持久化 | failed | EBUSY: resource busy or locked, open 'F:\TPA\test-restore-20261130\APP_Test\reports\app\20261211122210993-T10-68676\http-requests.jsonl' |
| PROFILE06 | 跳过引导只结束引导而不覆盖已有偏好 | passed |  |
| PROFILE07 | 已完成的偏好引导不能由客户端重置 | passed |  |
| PROFILE08 | 账号资料和引导状态互相隔离 | passed |  |
| PROFILE09 | 重启服务后个人资料偏好和引导完成状态不丢失 | passed |  |
| PROFILE10 | 个人资料响应禁止缓存且不允许直接自报联系方式验证状态 | passed |  |
| CHAT01 | 对话请求保留合法多轮历史并规范化空白 | passed |  |
| CHAT02 | 拒绝客户端system角色和自报用户身份 | passed |  |
| CHAT03 | 消息条数单条长度与总长度边界严格校验 | passed |  |
| CHAT04 | 上下文拒绝未知字段并消除控制字符与重复地点 | passed |  |
| CHAT05 | 关闭对话模型返回明确503且不发网络请求 | passed |  |
| CHAT06 | 实际对话请求含系统约束和用户问题但不发送用户标识 | passed |  |
| CHAT07 | 有效模型回复返回真实文本来源请求号与用量 | passed |  |
| CHAT08 | 拒绝被截断拒答空文本和上游错误而不伪造成功 | passed |  |
| CHAT09 | 实际慢响应超时后返回503且不泄露供应商地址 | passed |  |
| CHAT10 | 对话限频按用户隔离且窗口到期后恢复 | passed |  |
| CHAT11 | 他人行程上下文被拒绝且不会调用模型 | passed |  |
| CHAT12 | 真实行程读取器仅导入本人已保存的日程与地点 | passed |  |
| CHAT13 | 严格准确性模式对编造票价重试后仍拒绝 | passed |  |
| CHAT14 | 准确性检查区分编造票价和普通旅行预算 | passed |  |
| ACT01 | 活动开始时间时长与跨日输入边界独立校验 | passed |  |
| ACT02 | 草稿不能添加活动且没有部分写入 | passed |  |
| ACT03 | 添加活动由真实服务保存并只递增一次revision | failed | POST /trips/fec9e32e-fb91-4ac0-b964-d5a784b643be/activities  503 !== 200  |
| ACT04 | 活动采用服务端POI解析坐标而不信任客户端 | failed | POST /trips/4d09d55a-39ff-46f7-ac76-2a1b1d64b717/activities  503 !== 200  |
| ACT05 | 跨城POI被拒绝而原日程保持不变 | failed | EBUSY: resource busy or locked, open 'F:\TPA\test-restore-20261130\APP_Test\reports\app\20261211122210993-T10-68676\http-requests.jsonl' |
| ACT06 | 活动与景点或其他活动时间冲突不落库 | failed | POST /trips/1091a46c-04d9-4c2a-8ffc-b42d3dd90ac6/activities  503 !== 200  |
| ACT07 | 活动日期必须位于当前行程范围 | failed | Expected values to be strictly equal:  503 !== 400  |
| ACT08 | 编辑活动内容保留身份并持久化新时间 | failed | POST /trips/100bf78b-6324-429d-ab93-012df111e856/activities  503 !== 200  |
| ACT09 | 过期revision不能新增或删除活动 | failed | POST /trips/139bafc2-c5bf-4fca-b101-c8fe4d8d5722/activities  503 !== 200  |
| ACT10 | 删除活动不删除公共地点或原景点安排 | failed | POST /trips/0ca9e64d-0d73-4984-9d9b-1517cf449e8e/activities  503 !== 200  |
| ACT11 | 他人行程活动搜索新增修改和删除均被拒绝 | failed | POST /trips/6991b1d1-c4e0-4199-8ba7-3d1bd6423e86/activities  503 !== 200  |
| ACT12 | 同一revision并发添加活动只允许一次提交 | failed | Expected values to be strictly deep-equal: + actual - expected    [ +   503, +   503 -   200, -   409   ]  |
| ACT13 | 已规划行程追加数据库景点且保留活动 | failed | POST /trips/07e38f28-2aa7-4dc9-97d1-4c5733377a9c/activities  503 !== 200  |
| ACT14 | 移除行程景点只改行程而不删除目录数据 | passed |  |
| LUG01 | 关闭出行提醒不生成任何日历事件 | passed |  |
| LUG02 | 上海日期在UTC跨日边界保持当地日期 | passed |  |
| LUG03 | 去返程购票提醒分别按各自日期提前十四天 | passed |  |
| LUG04 | 出发前提醒正确应用用户设置的提前小时数 | passed |  |
| LUG05 | 日历导出正确转义文本而不能注入额外事件 | passed |  |
| LUG06 | 季节行李建议包含理由且编号唯一并随季节变化 | passed |  |
| EX06 | 真实对话助手完成中文prompt到模型回复并保存证据 | blocked | BLOCKED: 真实模型专项需显式配置 TPA_APP_REAL_MODEL=1 |
| STATE01 | 新行程附加状态返回空的规范文档 | passed |  |
| STATE02 | 预约住宿行李和提醒设置保存后完整读回 | passed |  |
| STATE03 | 部分状态保存不会清空其他已保存字段 | passed |  |
| STATE04 | 他人不能读取或覆盖行程附加状态 | passed |  |
| STATE05 | 并发保存不同状态字段不会互相覆盖 | passed |  |
| STATE06 | 重启真实应用后住宿和打包勾选仍保留 | passed |  |
| STATE07 | 显式勾选到访幂等同步足迹且取消不影响独立到访 | passed |  |
