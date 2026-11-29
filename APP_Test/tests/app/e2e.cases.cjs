const assert = require("node:assert/strict");
const { world, image, page: items } = require("./support/world.cjs");
const { browser } = require("./support/browser.cjs");
async function planning(t, width) {
  const w = await world(t),
    u = await browser(t, { real: w, viewport: { width, height: 900 } });
  await w.call("PATCH", "/users/me", {
    travelPreferences: {
      themes: [],
      pace: "standard",
      transportMode: "walking",
      dailyBudget: 300,
    },
  });
  await u.login();
  await u.page.getByRole("button", { name: /新建行程/ }).click();
  await u.page.getByLabel("目的地").fill("杭州");
  await u.page.getByRole("button", { name: "杭州市", exact: true }).click();
  await u.page.getByLabel("出发日期").fill("2026-11-01");
  await u.page.getByLabel("返程日期").fill("2026-11-02");
  const catalog = items(
    await w.call(
      "GET",
      "/places?cityId=" + w.fixtures.input.cityId + "&pageSize=100",
    ),
  );
  const names = w.fixtures.places.map(
    (place) => catalog.find((row) => row.id === place.id).name,
  );
  for (const name of names) {
    const search = u.page.getByPlaceholder(/搜索.*的景点/);
    await search.fill(name);
    const option = u.page.getByRole("button", {
      name: new RegExp("^" + name + " .*＋$"),
    });
    await option.click();
  }
  await u.page.getByRole("button", { name: "生成行程", exact: true }).click();
  await u
    .expect(u.page.getByRole("heading", { name: "每日安排" }))
    .toBeVisible();
  const trips = items(await w.call("GET", "/trips"));
  assert.equal(trips.length, 1);
  assert.equal(trips[0].status, "draft");
  await u.page.getByRole("button", { name: "保存行程", exact: true }).click();
  await u
    .expect(u.page.getByRole("heading", { name: "我的行程" }))
    .toBeVisible();
  const saved = await w.getTrip(trips[0]);
  assert.equal(saved.status, "planned");
  assert.deepEqual(
    saved.days.flatMap((d) => d.items.map((i) => i.placeId)).sort(),
    w.fixtures.places.map((p) => p.id).sort(),
  );
  assert.deepEqual((await w.footprints()).litCities, []);
  await u.page.reload();
  await u.page.getByRole("button", { name: /^查看行程/ }).click();
  await u
    .expect(
      u.page.getByRole("checkbox", { name: "已游览" + names[0], exact: true }),
    )
    .toBeVisible();
  await u.noOverflow();
}
async function journaling(t, width) {
  const w = await world(t),
    u = await browser(t, { real: w, viewport: { width, height: 900 } });
  await u.login();
  // The catalog visit supplies a verified city offline. Edit the same visit through the actual memory form.
  const visit = await w.visit();
  await u.page.getByRole("button", { name: "足迹", exact: true }).click();
  await u.page.getByRole("button", { name: "编辑", exact: true }).click();
  await u.page.getByLabel("回忆标题（可选）").fill("真实端到端回忆");
  const body = "两张合成图片和纯文本正文";
  await u.page.getByLabel("回忆正文（可选）").fill(body);
  const files = ["one.png", "two.png"].map((name) => ({
    name,
    mimeType: "image/png",
    buffer: image(),
  }));
  await u.page.locator('input[type="file"]').setInputFiles(files);
  await u.page.getByRole("button", { name: "保存修改" }).click();
  await u
    .expect(
      u.page
        .getByRole("region", { name: "足迹列表" })
        .getByText(body, { exact: true }),
    )
    .toBeVisible();
  const entry = await w.call("GET", "/footprints/" + visit.id);
  assert.equal(entry.media.length, 2);
  for (const m of entry.media)
    assert.ok(
      (
        await w.request(
          "GET",
          "/footprints/media/" + m.id,
          undefined,
          w.a.token,
          200,
        )
      ).bytes.length > 0,
    );
  await u.page.reload();
  await u.page.getByRole("button", { name: "足迹", exact: true }).click();
  await u
    .expect(
      u.page
        .getByRole("region", { name: "足迹列表" })
        .getByText(body, { exact: true }),
    )
    .toBeVisible();
  assert.equal((await w.footprints()).litCities[0].visitCount, 1);
  await u.noOverflow();
}
module.exports = {
  E2E01: ["1280像素真实登录到规划确认保存刷新全流程", (t) => planning(t, 1280)],
  E2E02: ["390像素真实登录到规划确认保存刷新全流程", (t) => planning(t, 390)],
  E2E03: [
    "1280像素真实到访点亮图文上传与刷新全流程",
    (t) => journaling(t, 1280),
  ],
  E2E04: ["390像素真实到访点亮图文上传与刷新全流程", (t) => journaling(t, 390)],
};
