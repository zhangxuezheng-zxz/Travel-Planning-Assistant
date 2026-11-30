const assert = require("node:assert/strict");
const { world, error } = require("./support/world.cjs");
const preferences = {
  themes: ["nature", "history"],
  pace: "relaxed",
  transportMode: "transit",
  dailyBudget: 500,
};
module.exports = {
  PROFILE01: [
    "简介常住城市和旅行偏好完整保存并重新读取",
    async (t) => {
      const w = await world(t),
        patch = {
          bio: "合成旅行简介",
          homeCity: "杭州",
          travelPreferences: preferences,
        };
      await w.call("PATCH", "/users/me", patch);
      const me = await w.call("GET", "/users/me");
      for (const key of Object.keys(patch))
        assert.deepEqual(me[key], patch[key]);
    },
  ],
  PROFILE02: [
    "新行程继承本人旅行偏好而不更改已有行程",
    async (t) => {
      const w = await world(t),
        old = await w.createTrip();
      await w.call("PATCH", "/users/me", { travelPreferences: preferences });
      const trip = await w.createTrip();
      for (const key of ["themes", "pace", "transportMode"])
        assert.deepEqual(trip.planningInput[key], preferences[key]);
      assert.deepEqual((await w.getTrip(old)).planningInput, old.planningInput);
    },
  ],
  PROFILE03: [
    "每日预算接受1和100000边界及null",
    async (t) => {
      const w = await world(t);
      for (const dailyBudget of [1, 100000, null])
        assert.equal(
          (
            await w.call("PATCH", "/users/me", {
              travelPreferences: { ...preferences, dailyBudget },
            })
          ).travelPreferences.dailyBudget,
          dailyBudget,
        );
    },
  ],
  PROFILE04: [
    "非法预算重复主题和枚举不更新资料",
    async (t) => {
      const w = await world(t),
        before = await w.call("GET", "/users/me");
      for (const patch of [
        { dailyBudget: 0 },
        { dailyBudget: 100001 },
        { dailyBudget: 1.5 },
        { themes: ["nature", "nature"] },
        { pace: "fast" },
        { transportMode: "plane" },
      ])
        error(
          await w.request(
            "PATCH",
            "/users/me",
            { travelPreferences: { ...preferences, ...patch } },
            w.a.token,
          ),
          400,
          "VALIDATION_ERROR",
        );
      assert.deepEqual(
        (await w.call("GET", "/users/me")).travelPreferences,
        before.travelPreferences,
      );
    },
  ],
  PROFILE05: [
    "新注册用户需要偏好引导且完成状态会持久化",
    async (t) => {
      const w = await world(t);
      assert.equal(
        (await w.call("GET", "/users/me")).onboardingCompleted,
        false,
      );
      await w.call("PATCH", "/users/me", {
        travelPreferences: preferences,
        onboardingCompleted: true,
      });
      assert.equal(
        (await w.call("GET", "/users/me")).onboardingCompleted,
        true,
      );
      assert.equal((await w.login(w.a)).user.onboardingCompleted, true);
    },
  ],
  PROFILE06: [
    "跳过引导只结束引导而不覆盖已有偏好",
    async (t) => {
      const w = await world(t);
      await w.call("PATCH", "/users/me", { travelPreferences: preferences });
      const changed = await w.call("PATCH", "/users/me", {
        onboardingCompleted: true,
      });
      assert.equal(changed.onboardingCompleted, true);
      assert.deepEqual(changed.travelPreferences, preferences);
    },
  ],
  PROFILE07: [
    "已完成的偏好引导不能由客户端重置",
    async (t) => {
      const w = await world(t);
      await w.call("PATCH", "/users/me", { onboardingCompleted: true });
      error(
        await w.request(
          "PATCH",
          "/users/me",
          { onboardingCompleted: false },
          w.a.token,
        ),
        400,
        "VALIDATION_ERROR",
      );
      assert.equal(
        (await w.call("GET", "/users/me")).onboardingCompleted,
        true,
      );
    },
  ],
  PROFILE08: [
    "账号资料和引导状态互相隔离",
    async (t) => {
      const w = await world(t);
      await w.call("PATCH", "/users/me", {
        bio: "A的资料",
        travelPreferences: preferences,
        onboardingCompleted: true,
      });
      const b = await w.call("GET", "/users/me", undefined, 200, w.b);
      assert.notEqual(b.bio, "A的资料");
      assert.equal(b.onboardingCompleted, false);
    },
  ],
  PROFILE09: [
    "重启服务后个人资料偏好和引导完成状态不丢失",
    async (t) => {
      const w = await world(t);
      const saved = await w.call("PATCH", "/users/me", {
        bio: "重启后保留",
        travelPreferences: preferences,
        onboardingCompleted: true,
      });
      await w.restart();
      const me = await w.call("GET", "/users/me");
      for (const key of ["bio", "travelPreferences", "onboardingCompleted"])
        assert.deepEqual(me[key], saved[key]);
    },
  ],
  PROFILE10: [
    "个人资料响应禁止缓存且不允许直接自报联系方式验证状态",
    async (t) => {
      const w = await world(t),
        r = await w.request("GET", "/users/me", undefined, w.a.token, 200);
      assert.equal(r.headers.get("cache-control"), "no-store");
      for (const patch of [
        { emailVerified: true },
        { phoneVerified: true },
        { phone: "+8613800000000" },
      ])
        error(
          await w.request("PATCH", "/users/me", patch, w.a.token),
          400,
          "VALIDATION_ERROR",
        );
    },
  ],
};
