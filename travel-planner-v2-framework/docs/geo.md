# 行政区 GeoJSON 代理

`GET /api/geo/regions/:adcode`

足迹地图的省级下钻数据由服务端代理阿里 DataV.GeoAtlas，浏览器不再直接访问外网 GeoJSON。

## 请求

- `adcode`：6 位行政区代码，例如 `330000`（浙江）、`510000`（四川）。
- 无需登录；成功率受限流和缓存影响。
- 全国 `100000` 由前端打包，不调用本接口；台湾 `710000` 使用前端打包的县级数据。

## 响应

- `200`：GeoJSON `FeatureCollection`，至少包含一个 `features`。
- `400 VALIDATION_ERROR`：`adcode` 不是 6 位数字。
- `502 GEO_UNAVAILABLE`：DataV 超时、非 2xx 或返回格式异常。
- 响应头 `Cache-Control: public, max-age=86400`；服务端内存缓存 24 小时。

## 实现位置

- 控制器：`apps/api/src/geo/geo.controller.ts`
- 服务：`apps/api/src/geo/geo.service.ts`
- 前端加载：`apps/web/src/features/footprints/region-loader.ts`

## 说明

- 数据源为 DataV.GeoAtlas，使用时保留来源说明；仅用于行政区边界展示。
- DataV 不可用时返回明确 502，前端显示“行政区地图加载失败”并允许重试，不静默白屏。
- 服务端只访问固定 DataV 域名，不接受任意 URL，避免 SSRF。
