const assert = require("node:assert/strict");
const { setTimeout: delay } = require("node:timers/promises");
const { browser, TRIP_ID, JOURNAL_ID } = require("./support/browser.cjs");
const { image } = require("./support/world.cjs");
const fail = async (route, status, code) =>
  route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify({ code, message: "测试错误：" + code }),
  });
async function preview(t, options = {}) {
  const u = await browser(t, options);
  await u.open(`/trips/${TRIP_ID}/edit`);
  await u.page.getByRole("button", { name: "生成行程", exact: true }).click();
  await u
    .expect(u.page.getByRole("heading", { name: "每日安排", exact: true }))
    .toBeVisible();
  return u;
}
module.exports = {
  UI01: [
    "验证码注册提交约定字段并进入已登录页面",
    async (t) => {
      const u = await browser(t);
      await u.page.goto(u.url);
      await u.page.getByRole("button", { name: "注册账号" }).click();
      await u.page.getByLabel("邮箱", { exact: true }).fill("ui@tdd.invalid");
      await u.page.getByLabel("昵称").fill("UI测试用户");
      await u.page.getByRole("button", { name: "获取验证码" }).click();
      await u.page.getByLabel("验证码", { exact: true }).fill("123456");
      await u.page
        .getByLabel("密码", { exact: true })
        .fill("UI-fixture-password");
      await u.page.getByLabel("再次输入密码").fill("UI-fixture-password");
      await u.page.getByRole("button", { name: "验证并注册" }).click();
      await u
        .expect(u.page.getByRole("navigation", { name: "主导航" }))
        .toBeVisible();
      assert.equal(
        u.requests.filter(
          (r) => r.endpoint === "/auth/register" && r.method === "POST",
        ).length,
        1,
      );
    },
  ],
  UI02: [
    "空行程显示空状态而不是网络错误",
    async (t) => {
      const u = await browser(t, {
        handle: async ({ route, endpoint, method }) => {
          if (endpoint === "/trips" && method === "GET") {
            await route.fulfill({
              json: { items: [], page: 1, pageSize: 20, total: 0 },
            });
            return true;
          }
        },
      });
      await u.login();
      await u.page.getByRole("button", { name: "行程", exact: true }).click();
      await u
        .expect(u.page.getByText("还没有行程，创建你的第一份旅行计划。"))
        .toBeVisible();
      await u.expect(u.page.getByRole("alert")).toHaveCount(0);
    },
  ],
  UI03: [
    "非法日期在前端阻止生成并保留用户输入",
    async (t) => {
      const u = await browser(t);
      await u.open(`/trips/${TRIP_ID}/edit`);
      await u.page.getByLabel("出发日期").fill("2026-11-03");
      await u.page.getByLabel("返程日期").fill("2026-11-01");
      await u.page
        .getByRole("button", { name: "生成行程", exact: true })
        .click();
      await u.expect(u.page.getByRole("alert")).toBeVisible();
      assert.equal(
        u.requests.filter((r) => r.endpoint === "/recommendations/itinerary")
          .length,
        0,
      );
      await u.expect(u.page.getByLabel("出发日期")).toHaveValue("2026-11-03");
    },
  ],
  UI04: [
    "保存失败保留表单并停留当前步骤允许重试",
    async (t) => {
      const u = await browser(t, {
        handle: async ({ route, endpoint, method }) => {
          if (endpoint.startsWith("/trips/") && method === "PATCH") {
            await fail(route, 500, "INTERNAL_ERROR");
            return true;
          }
        },
      });
      await u.open(`/trips/${TRIP_ID}/edit`);
      await u.page.getByLabel("出发日期").fill("2026-11-02");
      await u.page
        .getByRole("button", { name: "保存草稿", exact: true })
        .click();
      await u.expect(u.page.getByText(/测试错误/)).toBeVisible();
      await u.expect(u.page.getByLabel("出发日期")).toHaveValue("2026-11-02");
      await u
        .expect(u.page.getByRole("button", { name: "保存草稿", exact: true }))
        .toBeEnabled();
    },
  ],
  UI05: [
    "推荐预览展示估算与开放时间未核实警告",
    async (t) => {
      const u = await preview(t);
      await u.page.getByText("时间为参考，开放及预约信息请行前确认").click();
      await u
        .expect(u.page.getByText("测试步行估算，需核实路线", { exact: true }))
        .toBeVisible();
      await u
        .expect(u.page.getByText("开放时间未核实", { exact: true }))
        .toBeVisible();
      await u
        .expect(u.page.getByText("规则规划", { exact: true }))
        .toHaveText(/rule|规则/);
    },
  ],
  UI06: [
    "存在未安排景点时展示名单并禁用完整确认",
    async (t) => {
      const u = await browser(t, {
        fixture: (f) => {
          f.proposal.unassignedPlaceIds = [f.places[1].id];
          f.proposal.days[1].items = [];
        },
      });
      await u.open(`/trips/${TRIP_ID}/edit`);
      await u.page
        .getByRole("button", { name: "生成行程", exact: true })
        .click();
      await u.expect(u.page.getByRole("alert")).toContainText("灵隐");
      await u
        .expect(u.page.getByRole("button", { name: "保存行程", exact: true }))
        .toHaveCount(0);
    },
  ],
  UI07: [
    "409冲突提示重新载入且不自动覆盖服务器版本",
    async (t) => {
      const u = await preview(t, {
        handle: async ({ route, endpoint }) => {
          if (endpoint.endsWith("/apply-proposal")) {
            await fail(route, 409, "REVISION_CONFLICT");
            return true;
          }
        },
      });
      await u.page
        .getByRole("button", { name: "保存行程", exact: true })
        .click();
      await u.expect(u.page.getByText(/返回列表重新读取/)).toBeVisible();
      assert.equal(
        u.requests.filter((r) => r.endpoint.endsWith("/apply-proposal")).length,
        1,
      );
    },
  ],
  UI08: [
    "方案过期保留条件并提供重新生成入口",
    async (t) => {
      const u = await preview(t, {
        handle: async ({ route, endpoint }) => {
          if (endpoint.endsWith("/apply-proposal")) {
            await fail(route, 410, "PROPOSAL_EXPIRED");
            return true;
          }
        },
      });
      await u.page
        .getByRole("button", { name: "保存行程", exact: true })
        .click();
      await u.expect(u.page.getByText(/推荐方案已过期/)).toBeVisible();
      await u
        .expect(u.page.getByRole("button", { name: "修改规划条件" }))
        .toBeEnabled();
      await u
        .expect(u.page.getByRole("heading", { name: "每日安排", exact: true }))
        .toBeVisible();
    },
  ],
  UI09: [
    "401保存失败引导登录而不是展示空行程",
    async (t) => {
      const u = await browser(t, {
        handle: async ({ route, endpoint, method }) => {
          if (endpoint.startsWith("/trips/") && method === "PATCH") {
            await fail(route, 401, "UNAUTHENTICATED");
            return true;
          }
        },
      });
      await u.open(`/trips/${TRIP_ID}/edit`);
      await u.page
        .getByRole("button", { name: "保存草稿", exact: true })
        .click();
      await u
        .expect(u.page.getByRole("button", { name: "登录", exact: true }))
        .toBeVisible();
      await u
        .expect(u.page.getByText("还没有行程，创建你的第一份旅行计划。"))
        .toHaveCount(0);
    },
  ],
  UI10: [
    "确认请求进行中禁用按钮并抑制重复点击",
    async (t) => {
      const u = await preview(t, {
        handle: async ({ route, endpoint, fixture: f }) => {
          if (endpoint.endsWith("/apply-proposal")) {
            await delay(300);
            await route.fulfill({
              json: {
                ...f.trip,
                status: "planned",
                revision: 4,
                days: f.proposal.days,
              },
            });
            return true;
          }
        },
      });
      await u.page
        .getByRole("button", { name: "保存行程", exact: true })
        .evaluate((button) => {
          button.click();
          button.click();
        });
      await u
        .expect(u.page.getByRole("button", { name: "正在保存…", exact: true }))
        .toBeDisabled();
      await u
        .expect(u.page.getByRole("heading", { name: "我的行程" }))
        .toBeVisible();
      assert.equal(
        u.requests.filter((r) => r.endpoint.endsWith("/apply-proposal")).length,
        1,
      );
    },
  ],
  UI11: [
    "景点搜索后返回的旧请求不能覆盖新关键词结果",
    async (t) => {
      const u = await browser(t, {
        handle: async ({ route, endpoint, body, fixture }) => {
          if (endpoint !== "/places/search-online") return;
          if (body.keyword === "旧查询") await delay(350);
          await route.fulfill({
            json: [
              {
                ...fixture.places[0],
                id: body.keyword === "旧查询" ? "old-result" : "new-result",
                name: body.keyword + "结果",
              },
            ],
          });
          return true;
        },
      });
      await u.open(`/trips/${TRIP_ID}/edit`);
      const search = u.page.getByPlaceholder(/搜索.*的景点/);
      const old = (request) =>
        request.url().endsWith("/places/search-online") &&
        request.postDataJSON().keyword === "旧查询";
      await search.fill("旧查询");
      const response = u.page.waitForResponse((r) => old(r.request()));
      await Promise.all([u.page.waitForRequest(old), search.press("Enter")]);
      await search.fill("新查询");
      await search.press("Enter");
      await response;
      await u
        .expect(u.page.getByRole("button", { name: /新查询结果/ }).last())
        .toBeVisible();
      await u
        .expect(u.page.getByRole("button", { name: /旧查询结果/ }))
        .toHaveCount(0);
    },
  ],
  UI12: [
    "图片上传失败保留正文与其余编辑内容",
    async (t) => {
      const u = await browser(t, {
        handle: async ({ route, endpoint, method }) => {
          if (endpoint.startsWith("/footprints/") && method === "PATCH") {
            await fail(route, 503, "DEPENDENCY_UNAVAILABLE");
            return true;
          }
        },
      });
      await u.open(`/journals/${JOURNAL_ID}`);
      await u.page.getByRole("button", { name: "编辑", exact: true }).click();
      await u.page
        .getByLabel("回忆正文（可选）")
        .fill("上传失败也要保留的正文");
      await u.page.locator('input[type="file"]').setInputFiles({
        name: "fixture.png",
        mimeType: "image/png",
        buffer: image(),
      });
      await u.page.getByRole("button", { name: "保存修改" }).click();
      await u.expect(u.page.getByText(/测试错误/)).toBeVisible();
      await u
        .expect(u.page.getByRole("img", { name: "fixture.png" }))
        .toBeVisible();
      await u
        .expect(u.page.getByLabel("回忆正文（可选）"))
        .toHaveValue("上传失败也要保留的正文");
    },
  ],
  UI13: [
    "手账纯文本展示不执行正文中的HTML脚本",
    async (t) => {
      const text =
        '<img src=x onerror="window.__tpaXss=1"><script>window.__tpaXss=1</script>';
      const u = await browser(t, {
        fixture: (f) => {
          f.journal.body = text;
        },
      });
      await u.open(`/journals/${JOURNAL_ID}`);
      await u.page.getByRole("button", { name: "展开", exact: true }).click();
      await u.expect(u.page.getByText(text, { exact: true })).toHaveText(text);
      assert.equal(await u.page.evaluate(() => window.__tpaXss), undefined);
      await u
        .expect(u.page.getByText(text, { exact: true }).locator("script,img"))
        .toHaveCount(0);
    },
  ],
  UI14: [
    "私人图片使用Bearer请求和Blob展示且URL不含token",
    async (t) => {
      let fetched = false;
      const id = "80000000-0000-4000-8000-000000000001";
      const u = await browser(t, {
        fixture: (f) => {
          f.journal.mediaIds = [id];
        },
        handle: async ({ route, req, endpoint }) => {
          if (endpoint === "/media/" + id) {
            assert.match(req.headers().authorization || "", /^Bearer /);
            assert.ok(!/token=/i.test(req.url()));
            fetched = true;
            await route.fulfill({ contentType: "image/png", body: image() });
            return true;
          }
        },
      });
      await u.open(`/journals/${JOURNAL_ID}`);
      const img = u.page.getByRole("img", { name: "手账图片", exact: true });
      await u.expect(img).toBeVisible();
      assert.ok(fetched);
      assert.match(await img.getAttribute("src"), /^blob:/);
    },
  ],
  UI15: [
    "390像素手机规划编辑页无横向溢出与运行错误",
    async (t) => {
      const u = await browser(t, { viewport: { width: 390, height: 844 } });
      await u.open(`/trips/${TRIP_ID}/edit`);
      await u.expect(u.page.getByLabel("出发日期")).toBeVisible();
      await u
        .expect(u.page.getByRole("button", { name: "生成行程", exact: true }))
        .toBeVisible();
      await u.noOverflow();
    },
  ],
  UI16: [
    "1280像素足迹页面展示标记点亮与随笔入口",
    async (t) => {
      const u = await browser(t);
      await u.page.route("**/areas_v3/bound/**", (route) =>
        route.fulfill({
          json: {
            type: "FeatureCollection",
            features: [
              {
                type: "Feature",
                properties: { name: "浙江省", exact: true, adcode: 330000 },
                geometry: {
                  type: "Polygon",
                  coordinates: [
                    [
                      [118, 28],
                      [123, 28],
                      [123, 32],
                      [118, 32],
                      [118, 28],
                    ],
                  ],
                },
              },
            ],
          },
        }),
      );
      await u.open("/footprints");
      await u
        .expect(
          u.page
            .getByRole("group", { name: "全国足迹分布图" })
            .getByRole("button", { name: "西湖" }),
        )
        .toBeVisible();
      await u
        .expect(u.page.getByRole("button", { name: "浙江省", exact: true }))
        .toHaveClass(/visited/);
      await u.noOverflow();
    },
  ],
  UI17: [
    "地图SDK加载失败仍可读取手账文字列表",
    async (t) => {
      const u = await browser(t);
      await u.page.route("**/areas_v3/bound/**", (route) => route.abort());
      await u.open("/footprints");
      await u
        .expect(u.page.locator(".atlas-panel").getByRole("alert"))
        .toBeVisible();
      await u
        .expect(u.page.getByRole("region", { name: "足迹列表" }))
        .toContainText("西湖回忆");
      assert.deepEqual(u.errors, []);
    },
  ],
  UI18: [
    "更换城市前确认清空旧景点且采用服务器新状态",
    async (t) => {
      const city = "20000000-0000-4000-8000-000000000099";
      const u = await browser(t, {
        fixture: (f) =>
          f.destinations.push({
            ...f.destinations[1],
            id: city,
            name: "另一城市",
          }),
        handle: async ({ route, method, endpoint, fixture: f, body }) => {
          if (endpoint === `/trips/${TRIP_ID}` && method === "PATCH") {
            assert.equal(body.planningInput.cityId, city);
            await route.fulfill({
              json: {
                ...f.trip,
                revision: f.trip.revision + 1,
                planningInput: {
                  ...f.trip.planningInput,
                  cityId: city,
                  selectedPlaceIds: [],
                },
              },
            });
            return true;
          }
        },
      });
      await u.open(`/trips/${TRIP_ID}/edit`);
      await u.page.getByLabel("目的地").fill("另一城市");
      const [dialog] = await Promise.all([
        u.page.waitForEvent("dialog"),
        u.page.getByRole("button", { name: "另一城市", exact: true }).click(),
      ]);
      assert.match(dialog.message(), /清空已选景点/);
      await u.expect(u.page.getByLabel("目的地")).toHaveValue("另一城市");
      await u
        .expect(u.page.getByRole("button", { name: /^移除/ }))
        .toHaveCount(0);
      assert.ok(
        u.requests.some(
          (r) => r.method === "PATCH" && r.body?.planningInput?.cityId === city,
        ),
      );
    },
  ],
  UI19: [
    "刷新重新登录后从服务器恢复草稿日期与选择",
    async (t) => {
      const u = await browser(t);
      await u.open(`/trips/${TRIP_ID}/edit`);
      await u.page.reload();
      await u
        .expect(u.page.getByLabel("出发日期"))
        .toHaveValue(u.fixture.input.startDate);
      for (const id of u.fixture.trip.planningInput.selectedPlaceIds)
        await u
          .expect(
            u.page.getByRole("button", {
              name:
                "移除" + u.fixture.places.find((place) => place.id === id).name,
              exact: true,
            }),
          )
          .toBeVisible();
    },
  ],
  UI20: [
    "确认仅提交proposalId和expectedRevision不提交可信日程JSON",
    async (t) => {
      const u = await preview(t);
      await u.page
        .getByRole("button", { name: "保存行程", exact: true })
        .click();
      await u
        .expect(u.page.getByRole("heading", { name: "我的行程" }))
        .toBeVisible();
      const req = u.requests.find((r) =>
        r.endpoint.endsWith("/apply-proposal"),
      );
      assert.deepEqual(req.body, {
        proposalId: u.fixture.proposal.proposalId,
        expectedRevision: u.fixture.trip.revision + 1,
      });
    },
  ],
};
