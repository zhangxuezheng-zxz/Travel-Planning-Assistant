# 交通票、酒店出发与就近分天

## 使用方式

进入已创建行程，打开右侧“交通”，点击“添加交通票”。可录入火车或航班、车次／航班号、出发／到达站、完整出发及到达日期时间，并设置接驳预留和出发提醒。移动端使用相同工具入口。

- “抵达目的地”：抵达时间加接驳预留后才可游览。
- “离开目的地”：出发时间减接驳预留前结束游览。
- “途中接驳”：乘坐区间及前后接驳预留不安排景点或活动。
- 当前输入统一为北京时间（UTC+08:00），跨日／跨月／跨年填写实际日期，不用“到达时分减出发时分”计算时长。
- 完成提醒、关闭提醒、标记已出行或删除交通票后，取消该票的出发提醒；已出行仍保留实际交通时间约束。

新增或修改交通票、住宿后，原景点安排保留，冲突在相应日期显示。点击“按酒店与交通重新规划”，确认后替换景点分日和时间；固定活动保留。排不下时返回422及未安排景点ID，原行程与版本均不变。

酒店出发按前一晚住宿匹配，退房／换酒店当天从旧酒店出发；首日使用当日已录入酒店作为基地。酒店缺少日期或定位时提示补充，不猜坐标。地图包括“酒店 → 首站”路线，支持公交详情及高德跳转。排程首段独立记录在logistics响应中，不把酒店混入景点数量。

## 排程规则

按真实GCJ-02坐标进行容量约束空间分组，优先沿地理间隔划分相邻景点，组内最近邻排序。正式创建仍查询服务端路线并检查每日预算。手动重新规划时，按距离估算预留交通，计入酒店首段、交通票以及固定活动；估算明确标记，实际路线由行程地图另行查询。约束不足以安排时尝试其他日期，仍放不下则拒绝整次重排。

此算法属于确定性的启发式规划，不保证全局最短路线；未自动执行营业时间、门票或预约可用性核验。既有开放时间提示仍保留。

## 数据与接口

迁移：`apps/api/migrations/202612100001_transport_tickets.js`。
交通票保存在PostgreSQL的`transport_tickets`表，删除行程时级联删除；酒店仍在`trip_state.state.stays`，景点安排仍在`trip_days/trip_items`。

全部接口需要`Authorization: Bearer <token>`，只允许访问当前用户行程：

| 方法   | 路径                                                          | 用途                                       |
| ------ | ------------------------------------------------------------- | ------------------------------------------ |
| GET    | /api/trips/:id/transport-tickets                              | 读取交通票                                 |
| POST   | /api/trips/:id/transport-tickets                              | 新增，expectedRevision=0                   |
| PATCH  | /api/trips/:id/transport-tickets/:ticketId                    | 完整更新，带该票当前revision               |
| DELETE | /api/trips/:id/transport-tickets/:ticketId?expectedRevision=1 | 按票版本删除                               |
| GET    | /api/trips/:id/logistics                                      | 每日酒店、游览窗口、首段预留与冲突         |
| POST   | /api/trips/:id/replan                                         | 带行程expectedRevision，按全部约束重新规划 |

新增／更新请求字段：

```json
{
  "expectedRevision": 0,
  "type": "train",
  "role": "arrival",
  "number": "G102",
  "departureStation": "上海虹桥站",
  "arrivalStation": "北京南站",
  "departureAt": "2026-12-31T07:00:00+08:00",
  "arrivalAt": "2026-12-31T12:30:00+08:00",
  "bufferMinutes": 60,
  "reminderEnabled": true,
  "reminderLeadMinutes": 60,
  "reminderCompleted": false,
  "completed": false
}
```

时间字段须使用上例格式，秒为00。预留0–360分钟，提前提醒0–1440分钟；到达晚于出发且最长7天。抵达／离开时间应在行程日期内，途中接驳须与行程相交。版本冲突409；未登录401；不存在或非本人行程404；非法输入400；无法安排或日程冲突422。

提醒复用全局前台定时检查，页面打开且可见时检查，每30秒一轮；提醒配置和完成状态在服务端保存。不提供关页后的系统通知、短信或邮件提醒。

## 验证

```powershell
npm run db:migrate
npm run build
npm run lint
npm test
# 使用独立且以_test结尾的数据库，不使用生产库
$env:TRIP_TEST_DATABASE_URL = 'postgresql://用户:密码@localhost:5433/transport_test'
npm run test:transport
```
