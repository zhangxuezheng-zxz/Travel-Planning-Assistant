# 行程住宿管理

入口：行程详情右侧“住宿”。支持多段住宿、入住与退房日期、编辑、确认删除、地图定位与导航。每日行程显示“第 N 天晚住 · 酒店名”。住宿数据保存在现有 PostgreSQL `trip_state.state` 的 `stays` 与 `staysRevision` 字段，无需新增表或清空数据库。

## 日期与定位约定

- 入住当天计入住宿，退房当天不计入：12 月 1 日入住、12 月 3 日退房，在 1、2 日显示住宿。
- 住宿必须落在行程日期内，最晚允许在行程结束次日退房。同一晚不能安排两家住宿，相邻退房/入住日期可以换酒店。最多 30 段住宿，每段最多 30 晚。
- 旧单条住宿的文字保留为待补日期记录，编辑后即可补全日期。旧客户端坐标不直接视为已核验地点。
- 搜索及保存 POI 通过服务端高德服务完成，限制在行程城市。客户端不能提交经纬度；服务端按 POI ID 读取真实名称、地址和 GCJ-02 坐标。
- 未配置地图 Key、搜索失败或没有结果时，可以仅保存文字。传 `poiId: null` 时不请求高德，也不生成坐标。已选择 POI 但核验失败时不悄悄保存错误位置，用户可以切换“仅保存文字”后重试。
- 住宿列表有独立版本号；客户端必须带刚读取的 `revision`，并发编辑冲突返回 409，不会覆盖其他人的修改。修改行李等附加状态不会覆盖住宿。

## API

以下接口全部需要 `Authorization: Bearer <accessToken>`，身份只取自登录凭证。其他用户的行程返回 404。

| 方法   | 路径（含 `/api` 前缀）                                | 说明                                           |
| ------ | ----------------------------------------------------- | ---------------------------------------------- |
| GET    | `/api/trips/:tripId/stays`                            | 返回 `{ items: TripStay[], revision: number }` |
| GET    | `/api/trips/:tripId/stay-locations?keywords=酒店名`   | 搜索当前城市高德地点，关键词 1～80 字          |
| POST   | `/api/trips/:tripId/stays`                            | 新增住宿，返回更新后的列表与版本               |
| PATCH  | `/api/trips/:tripId/stays/:stayId`                    | 修改住宿，返回更新后的列表与版本               |
| DELETE | `/api/trips/:tripId/stays/:stayId?expectedRevision=1` | 删除住宿，返回更新后的列表与版本               |

新增与修改请求（未知字段包括经纬度均返回 400）：

```json
{
  "expectedRevision": 0,
  "name": "住宿名称",
  "address": "住宿地址",
  "checkInDate": "2026-12-01",
  "checkOutDate": "2026-12-03",
  "poiId": null
}
```

`poiId` 为选中的高德 POI ID 时，服务端返回的名称、地址和坐标覆盖客户端文字；为 `null` 时只保存文字，`location` 为 `null`。`TripStayInput`、`TripStay`、`TripStayList` 在 `@travel/shared` 导出。

错误：未登录为 401 `UNAUTHENTICATED`；无权访问或记录不存在为 404 `NOT_FOUND`；参数不合法为 400 `VALIDATION_ERROR`；日期越界为 400 `INVALID_DATE_RANGE`；版本过期为 409 `REVISION_CONFLICT`；同晚住宿重叠为 409 `STAY_DATE_CONFLICT`。高德服务缺少配置/不可用时返回 503，响应不暴露 Key。

现有 `PUT /api/trips/:id/state` 不能直接写入 `stays`、`staysRevision` 或非空 `stayLocation`，避免绕过版本控制或地点核验；住宿请使用上述专用接口。

## 首页对话导入

`GET /api/trips/chat-context` 每条行程新增 `stays` 数组，`days[].stays` 是该晚住宿。旧字段保持兼容，读取接口仍只读并按当前用户隔离数据。

首页现有对话中的行程导入同样从服务端读取住宿日期、名称、地址与定位信息，不能由客户端伪造其他用户的住宿数据。没有日期的旧记录保留在总住宿列表，不推断其具体夜晚。
