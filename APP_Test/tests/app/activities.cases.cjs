const assert = require("node:assert/strict");
const { world, error, cleanTrip } = require("./support/world.cjs");
const { sut } = require("../tdd/support/context.cjs");
const input = (trip) => ({
  expectedRevision: trip.revision,
  title: "晚间活动",
  notes: "合成备注",
  date: trip.days[0].date,
  startTime: "20:00",
  durationMinutes: 30,
  poiId: "TEST_POI_HZ",
});
async function setup(t) {
  const w = await world(t);
  const location = w.useActivityLocations();
  return { w, location, trip: await w.plannedTrip() };
}
module.exports = {
  ACT01: [
    "活动开始时间时长与跨日输入边界独立校验",
    () => {
      const validate = sut("trips/trip-activity-validation.js").activityInput;
      const body = {
        expectedRevision: 1,
        title: "测试",
        notes: "",
        date: "2026-11-01",
        startTime: "12:00",
        durationMinutes: 5,
        poiId: "TEST_POI",
      };
      assert.equal(validate(body).durationMinutes, 5);
      assert.equal(
        validate({ ...body, durationMinutes: 720 }).durationMinutes,
        720,
      );
      for (const patch of [
        { durationMinutes: 4 },
        { durationMinutes: 721 },
        { startTime: "24:00" },
        { startTime: "23:59", durationMinutes: 5 },
        { coordinates: { longitude: 0 } },
        { poiId: "bad?id" },
      ])
        assert.throws(
          () => validate({ ...body, ...patch }),
          (e) => e.getStatus() === 400,
        );
    },
  ],
  ACT02: [
    "草稿不能添加活动且没有部分写入",
    async (t) => {
      const w = await world(t);
      w.useActivityLocations();
      const trip = await w.preparedTrip();
      error(
        await w.request(
          "POST",
          `/trips/${trip.id}/activities`,
          input({ ...trip, days: [{ date: trip.planningInput.startDate }] }),
          w.a.token,
        ),
        422,
        "INVALID_SCHEDULE",
      );
      assert.equal((await w.getTrip(trip)).activities?.length ?? 0, 0);
    },
  ],
  ACT03: [
    "添加活动由真实服务保存并只递增一次revision",
    async (t) => {
      const { w, trip } = await setup(t),
        saved = await w.call(
          "POST",
          `/trips/${trip.id}/activities`,
          input(trip),
        );
      assert.equal(saved.revision, trip.revision + 1);
      assert.equal(saved.activities.length, 1);
      assert.equal(saved.activities[0].title, "晚间活动");
      assert.deepEqual((await w.getTrip(trip)).activities, saved.activities);
    },
  ],
  ACT04: [
    "活动采用服务端POI解析坐标而不信任客户端",
    async (t) => {
      const { w, trip, location } = await setup(t),
        saved = await w.call(
          "POST",
          `/trips/${trip.id}/activities`,
          input(trip),
        );
      assert.equal(
        saved.activities[0].coordinates.longitude,
        location.longitude,
      );
      error(
        await w.request(
          "POST",
          `/trips/${trip.id}/activities`,
          { ...input(saved), longitude: 0, latitude: 0 },
          w.a.token,
        ),
        400,
        "VALIDATION_ERROR",
      );
    },
  ],
  ACT05: [
    "跨城POI被拒绝而原日程保持不变",
    async (t) => {
      const { w, trip, location } = await setup(t);
      location.cityAdcode = "110100";
      error(
        await w.request(
          "POST",
          `/trips/${trip.id}/activities`,
          input(trip),
          w.a.token,
        ),
        400,
        "VALIDATION_ERROR",
      );
      assert.deepEqual(cleanTrip(await w.getTrip(trip)), cleanTrip(trip));
    },
  ],
  ACT06: [
    "活动与景点或其他活动时间冲突不落库",
    async (t) => {
      const { w, trip } = await setup(t),
        first = await w.call(
          "POST",
          `/trips/${trip.id}/activities`,
          input(trip),
        );
      for (const startTime of ["20:10", trip.days[0].items[0].startTime])
        error(
          await w.request(
            "POST",
            `/trips/${trip.id}/activities`,
            { ...input(first), startTime },
            w.a.token,
          ),
          422,
          "ACTIVITY_TIME_CONFLICT",
        );
      assert.equal((await w.getTrip(trip)).activities.length, 1);
    },
  ],
  ACT07: [
    "活动日期必须位于当前行程范围",
    async (t) => {
      const { w, trip } = await setup(t);
      error(
        await w.request(
          "POST",
          `/trips/${trip.id}/activities`,
          { ...input(trip), date: "2020-01-01" },
          w.a.token,
        ),
        400,
        "VALIDATION_ERROR",
      );
      assert.equal((await w.getTrip(trip)).activities?.length ?? 0, 0);
    },
  ],
  ACT08: [
    "编辑活动内容保留身份并持久化新时间",
    async (t) => {
      const { w, trip } = await setup(t),
        saved = await w.call(
          "POST",
          `/trips/${trip.id}/activities`,
          input(trip),
        ),
        id = saved.activities[0].id;
      const changed = await w.call(
        "PATCH",
        `/trips/${trip.id}/activities/${id}`,
        { ...input(saved), title: "改名活动", startTime: "21:00" },
      );
      assert.equal(changed.activities[0].id, id);
      assert.equal(changed.activities[0].title, "改名活动");
      assert.equal((await w.getTrip(trip)).activities[0].startTime, "21:00");
    },
  ],
  ACT09: [
    "过期revision不能新增或删除活动",
    async (t) => {
      const { w, trip } = await setup(t),
        saved = await w.call(
          "POST",
          `/trips/${trip.id}/activities`,
          input(trip),
        );
      error(
        await w.request(
          "POST",
          `/trips/${trip.id}/activities`,
          input(trip),
          w.a.token,
        ),
        409,
        "REVISION_CONFLICT",
      );
      error(
        await w.request(
          "DELETE",
          `/trips/${trip.id}/activities/${saved.activities[0].id}?expectedRevision=${trip.revision}`,
          undefined,
          w.a.token,
        ),
        409,
        "REVISION_CONFLICT",
      );
      assert.equal((await w.getTrip(trip)).activities.length, 1);
    },
  ],
  ACT10: [
    "删除活动不删除公共地点或原景点安排",
    async (t) => {
      const { w, trip } = await setup(t),
        saved = await w.call(
          "POST",
          `/trips/${trip.id}/activities`,
          input(trip),
        );
      const changed = await w.call(
        "DELETE",
        `/trips/${trip.id}/activities/${saved.activities[0].id}?expectedRevision=${saved.revision}`,
      );
      assert.deepEqual(changed.activities, []);
      assert.deepEqual(changed.days, trip.days);
      assert.equal(
        (
          await w.call(
            "GET",
            "/places/" + trip.planningInput.selectedPlaceIds[0],
          )
        ).id,
        trip.planningInput.selectedPlaceIds[0],
      );
    },
  ],
  ACT11: [
    "他人行程活动搜索新增修改和删除均被拒绝",
    async (t) => {
      const { w, trip } = await setup(t),
        saved = await w.call(
          "POST",
          `/trips/${trip.id}/activities`,
          input(trip),
        ),
        path = `/trips/${trip.id}`;
      for (const [method, tail, body] of [
        ["GET", "/activity-locations?keywords=咖啡", undefined],
        ["POST", "/activities", input(saved)],
        ["PATCH", "/activities/" + saved.activities[0].id, input(saved)],
        [
          "DELETE",
          `/activities/${saved.activities[0].id}?expectedRevision=${saved.revision}`,
          undefined,
        ],
      ])
        error(
          await w.request(method, path + tail, body, w.b.token),
          404,
          "NOT_FOUND",
        );
    },
  ],
  ACT12: [
    "同一revision并发添加活动只允许一次提交",
    async (t) => {
      const { w, trip } = await setup(t),
        responses = await Promise.all(
          [1, 2].map(() =>
            w.request(
              "POST",
              `/trips/${trip.id}/activities`,
              input(trip),
              w.a.token,
            ),
          ),
        );
      assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
      assert.equal((await w.getTrip(trip)).activities.length, 1);
    },
  ],
  ACT13: [
    "已规划行程追加数据库景点且保留活动",
    async (t) => {
      const { w, trip } = await setup(t),
        saved = await w.call(
          "POST",
          `/trips/${trip.id}/activities`,
          input(trip),
        );
      const changed = await w.call("POST", `/trips/${trip.id}/scenic-stops`, {
        expectedRevision: saved.revision,
        placeId: w.fixtures.places[2].id,
        date: trip.days[1].date,
      });
      assert.ok(
        changed.planningInput.selectedPlaceIds.includes(
          w.fixtures.places[2].id,
        ),
      );
      assert.deepEqual(changed.activities, saved.activities);
    },
  ],
  ACT14: [
    "移除行程景点只改行程而不删除目录数据",
    async (t) => {
      const { w, trip } = await setup(t),
        placeId = trip.planningInput.selectedPlaceIds[0];
      const changed = await w.call(
        "DELETE",
        `/trips/${trip.id}/scenic-stops/${placeId}?expectedRevision=${trip.revision}`,
      );
      assert.ok(!changed.planningInput.selectedPlaceIds.includes(placeId));
      assert.ok(
        !changed.days
          .flatMap((d) => d.items)
          .some((x) => x.placeId === placeId),
      );
      assert.equal((await w.call("GET", "/places/" + placeId)).id, placeId);
    },
  ],
};
