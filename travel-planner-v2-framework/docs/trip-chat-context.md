# 首页对话导入行程：只读接口

`GET /api/trips/chat-context` 返回当前登录用户已保存的行程，供首页展示导入列表、选择行程并作为对话上下文。接口不创建或修改行程，也不调用模型或高德服务。

请求头：`Authorization: Bearer <登录返回的 accessToken>`。用户身份取自服务端验证的令牌，不接受 `userId`、`ownerId` 参数。共享 TypeScript 类型为 `@travel/shared` 导出的 `TripChatContextPage`。

## 请求参数

| 参数       | 说明                               |
| ---------- | ---------------------------------- |
| `page`     | 可选，默认 1，正整数，最大 1000000 |
| `pageSize` | 可选，默认 20，正整数，最大 100    |

按行程更新时间倒序、ID 倒序分页，与现有行程列表一致。未知参数返回 400。要加载全部行程，应继续读取下一页，直至已读取数量达到 `total`；不要把第一页视为全部数据。

## 成功返回：200

```json
{
  "items": [
    {
      "id": "11000000-0000-4000-8002-000000000001",
      "title": "北京之旅",
      "status": "planned",
      "revision": 3,
      "city": { "id": "11000000-0000-4000-8000-000000000001", "name": "北京" },
      "timeZone": "Asia/Shanghai",
      "startDate": "2026-12-01",
      "endDate": "2026-12-02",
      "themes": ["history"],
      "pace": "standard",
      "transportMode": "transit",
      "selectedPlaces": [
        {
          "id": "11000000-0000-4000-8001-000000000001",
          "name": "故宫博物院",
          "address": "北京市东城区景山前街4号",
          "available": true
        }
      ],
      "days": [
        {
          "date": "2026-12-01",
          "stays": [],
          "items": [
            {
              "placeId": "11000000-0000-4000-8001-000000000001",
              "position": 0,
              "startTime": "09:00",
              "durationMinutes": 180,
              "travelMinutesFromPrevious": 0,
              "travelTimeSource": "none",
              "reason": "历史文化",
              "place": {
                "id": "11000000-0000-4000-8001-000000000001",
                "name": "故宫博物院",
                "address": "北京市东城区景山前街4号",
                "available": true
              }
            }
          ]
        }
      ],
      "activities": [],
      "stays": [],
      "updatedAt": "2026-12-01T00:00:00.000Z"
    }
  ],
  "page": 1,
  "pageSize": 20,
  "total": 1
}
```

- `selectedPlaces` 包含已选景点；`days[].items` 是已保存的每日安排，按 `position` 升序，保留开始时间、游玩分钟数及上一段交通分钟数。日期为 `YYYY-MM-DD`，当地时间为 `HH:mm`。`travelTimeSource=estimate` 表示估算，不能向用户描述为实时交通。
- `activities` 返回用户添加的高德地点活动，结构沿用 `TripActivity`，含标题、备注、日期、开始时间、时长、地点名称、地址和 GCJ-02 坐标；活动独立于景点安排，导入时需一起读取。
- `stays` 为行程的全部住宿记录，含名称、地址、入住与退房日期和服务端核验的位置（未定位时 `location=null`）；`days[].stays` 为该日夜晚住宿，入住日包含、退房日不包含。旧住宿可能没有日期，不会自行推断夜晚。详见 [住宿管理](trip-stays.md)。
- `status=draft` 表示草稿，日期可能为 `null`、`days` 可能为空；不能自行声称已有完整排程。
- 景点资料从数据库批量读取。记录已缺失或不属于行程城市时，保留 ID 和已保存的安排，返回 `available=false`、`name/address=null`。城市记录缺失时 `city.name=null`。
- 无行程时返回 `{ "items": [], "page": 1, "pageSize": 20, "total": 0 }`。超过末页也是 200、空数组，`total` 仍为当前用户的行程总数。
- 不返回邮箱、手机号、令牌或 `ownerId`。成功响应带 `Cache-Control: private, no-store`，避免用户切换账号后缓存私人行程。

## 错误约定

| HTTP | code               | 情况                                                   |
| ---- | ------------------ | ------------------------------------------------------ |
| 400  | `VALIDATION_ERROR` | 分页不合法、重复分页参数、未知参数（包括伪造用户参数） |
| 401  | `UNAUTHENTICATED`  | 未登录、令牌失效或过期                                 |
| 500  | `INTERNAL_ERROR`   | 内部异常，客户端仅展示通用错误信息                     |

统一错误结构为 `{ "code": "UNAUTHENTICATED", "message": "请先登录" }`，可带 `details`。该接口没有行程 ID 参数，也不会返回其他用户的行程；空列表不使用 404。

## 首页调用示例

```ts
import type { TripChatContextPage } from '@travel/shared';

const response = await fetch('/api/trips/chat-context?page=1&pageSize=20', {
  headers: { Authorization: `Bearer ${accessToken}` },
});
if (!response.ok) throw await response.json();
const data: TripChatContextPage = await response.json();
// 展示 data.items，让用户选择行程，再将该条记录交给对话导入逻辑。
```

该接口只提供数据，不改变现有 `POST /api/chat/messages` 的请求契约；首页如何组织模型上下文由对话模块实现。
