const assert = require("node:assert/strict");
const { world, actor, error } = require("./support/world.cjs");
module.exports = {
  VERIFY01: [
    "验证码注册成功后邮箱已验证且凭据不出现在用户响应中",
    async (t) => {
      const w = await world(t, { users: false }),
        a = await w.register();
      assert.equal(a.user.emailVerified, true);
      for (const field of [
        "passwordHash",
        "digest",
        "credentialVersion",
        "sessions",
      ])
        assert.equal(a.user[field], undefined);
      assert.ok((await w.login(a)).token);
    },
  ],
  VERIFY02: [
    "缺少验证码不能注册且不会新增账号",
    async (t) => {
      const w = await world(t, { users: false }),
        a = actor();
      error(
        await w.request("POST", "/auth/register", a),
        400,
        "VALIDATION_ERROR",
      );
      assert.equal(
        (
          await w.db.admin.query(
            "SELECT count(*)::int AS n FROM users WHERE email=$1",
            [a.email],
          )
        ).rows[0].n,
        0,
      );
    },
  ],
  VERIFY03: [
    "错误验证码失败后同一个有效验证码仍可完成注册",
    async (t) => {
      const w = await world(t, { users: false }),
        a = actor(),
        code = await w.code("email", a.email, "register");
      const wrong = code === "000000" ? "111111" : "000000";
      error(
        await w.request("POST", "/auth/register", { ...a, code: wrong }),
        400,
        "INVALID_CODE",
      );
      await w.request("POST", "/auth/register", { ...a, code }, undefined, 201);
      assert.equal((await w.login(a)).user.emailVerified, true);
    },
  ],
  VERIFY04: [
    "同一验证码并发提交只有一次能被消费",
    async (t) => {
      const w = await world(t, { users: false }),
        a = actor(),
        code = await w.code("email", a.email, "register");
      const results = await Promise.all(
        [1, 2].map(() => w.request("POST", "/auth/register", { ...a, code })),
      );
      assert.deepEqual(results.map((r) => r.status).sort(), [201, 400]);
      assert.equal(
        (
          await w.db.admin.query(
            "SELECT count(*)::int AS n FROM users WHERE email=$1",
            [a.email],
          )
        ).rows[0].n,
        1,
      );
    },
  ],
  VERIFY05: [
    "注册用途验证码不能用于重置密码",
    async (t) => {
      const w = await world(t),
        email = actor().email,
        code = await w.code("email", email, "register");
      error(
        await w.request("POST", "/auth/reset-password", {
          channel: "email",
          target: email,
          code,
          newPassword: actor().password,
        }),
        400,
        "INVALID_CODE",
      );
      await w.request("GET", "/users/me", undefined, w.a.token, 200);
    },
  ],
  VERIFY06: [
    "过期验证码被拒绝且账号不被创建",
    async (t) => {
      const w = await world(t, { users: false }),
        a = actor(),
        code = await w.code("email", a.email, "register");
      await w.db.admin.query(
        "UPDATE auth_challenges SET expires_at=now()-interval '1 second'",
      );
      error(
        await w.request("POST", "/auth/register", { ...a, code }),
        400,
        "INVALID_CODE",
      );
      assert.equal(
        (await w.db.admin.query("SELECT count(*)::int AS n FROM users")).rows[0]
          .n,
        0,
      );
    },
  ],
  VERIFY07: [
    "六十秒内重发验证码被限流而不覆盖原验证码",
    async (t) => {
      const w = await world(t, { users: false }),
        a = actor(),
        code = await w.code("email", a.email, "register");
      error(
        await w.request("POST", "/auth/code", {
          channel: "email",
          target: a.email,
          purpose: "register",
        }),
        429,
        "RATE_LIMITED",
      );
      await w.request("POST", "/auth/register", { ...a, code }, undefined, 201);
    },
  ],
  VERIFY08: [
    "退出登录撤销服务器会话且重复退出成功",
    async (t) => {
      const w = await world(t);
      await w.call("POST", "/auth/logout", {});
      error(
        await w.request("GET", "/users/me", undefined, w.a.token),
        401,
        "UNAUTHENTICATED",
      );
      await w.request("POST", "/auth/logout", {}, w.a.token, 200);
      await w.request("GET", "/users/me", undefined, w.b.token, 200);
    },
  ],
  VERIFY09: [
    "修改密码撤销本人全部会话并拒绝旧密码",
    async (t) => {
      const w = await world(t),
        otherSession = await w.login(w.a),
        password = actor().password;
      await w.call("POST", "/auth/password", {
        currentPassword: w.a.password,
        newPassword: password,
      });
      for (const token of [w.a.token, otherSession.token])
        error(
          await w.request("GET", "/users/me", undefined, token),
          401,
          "UNAUTHENTICATED",
        );
      error(
        await w.request("POST", "/auth/login", {
          email: w.a.email,
          password: w.a.password,
        }),
        401,
        "UNAUTHENTICATED",
      );
      assert.ok((await w.login({ ...w.a, password })).token);
    },
  ],
  VERIFY10: [
    "忘记密码通过真实验证码重置并撤销旧会话",
    async (t) => {
      const w = await world(t),
        code = await w.code("email", w.a.email, "reset-password"),
        password = actor().password;
      await w.request(
        "POST",
        "/auth/reset-password",
        { channel: "email", target: w.a.email, code, newPassword: password },
        undefined,
        200,
      );
      error(
        await w.request("GET", "/users/me", undefined, w.a.token),
        401,
        "UNAUTHENTICATED",
      );
      assert.ok((await w.login({ ...w.a, password })).token);
    },
  ],
  VERIFY11: [
    "更换联系方式需要原密码且错误密码不修改账号",
    async (t) => {
      const w = await world(t),
        target = actor().email;
      const challenge = await w.call("POST", "/auth/contact/code", {
        channel: "email",
        target,
      });
      error(
        await w.request(
          "POST",
          "/auth/contact",
          {
            channel: "email",
            target,
            code: challenge.developmentCode,
            currentPassword: "wrong-password",
          },
          w.a.token,
        ),
        400,
        "INCORRECT_PASSWORD",
      );
      assert.equal((await w.call("GET", "/users/me")).email, w.a.email);
    },
  ],
  VERIFY12: [
    "验证码错误次数在事务失败后仍被持久化",
    async (t) => {
      const w = await world(t, { users: false }),
        a = actor(),
        code = await w.code("email", a.email, "register");
      const wrong = code === "000000" ? "111111" : "000000";
      for (let i = 0; i < 5; i++)
        assert.equal(
          (await w.request("POST", "/auth/register", { ...a, code: wrong }))
            .status,
          400,
        );
      error(
        await w.request("POST", "/auth/register", { ...a, code }),
        400,
        "INVALID_CODE",
      );
      const result = await w.db.admin.query(
        "SELECT attempts FROM auth_challenges",
      );
      assert.equal(result.rows[0].attempts, 5);
    },
  ],
};
