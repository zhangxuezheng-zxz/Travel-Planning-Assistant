const assert = require("node:assert/strict");
const { world, error } = require("./support/world.cjs");
const route = (trip) => `/trips/${trip.id}/state`;
module.exports = {
  STATE01: [
    "新行程附加状态返回空的规范文档",
    async (t) => {
      const w = await world(t),
        trip = await w.createTrip(),
        state = await w.call("GET", route(trip));
      assert.deepEqual(state.visited, []);
      assert.deepEqual(state.bookings, {});
      assert.deepEqual(state.packing, []);
      assert.deepEqual(state.stay, { name: "", address: "" });
      assert.equal(state.reminders, null);
      assert.equal(state.stayLocation, null);
    },
  ],
  STATE02: [
    "预约住宿行李和提醒设置保存后完整读回",
    async (t) => {
      const w = await world(t),
        trip = await w.preparedTrip(),
        patch = {
          bookings: { [trip.planningInput.selectedPlaceIds[0]]: "booked" },
          stay: { name: "合成住宿", address: "合成地址" },
          packing: [{ id: "passport", label: "证件", packed: true }],
          reminders: {
            enabled: true,
            train: true,
            flight: false,
            saleTime: "10:00",
            departureTime: "08:00",
            departureLeadHours: 2,
            flightTicketLeadDays: 30,
            checkInLeadMinutes: 120,
            completed: [],
          },
        };
      await w.call("PUT", route(trip), patch);
      const state = await w.call("GET", route(trip));
      for (const key of Object.keys(patch))
        assert.deepEqual(state[key], patch[key]);
    },
  ],
  STATE03: [
    "部分状态保存不会清空其他已保存字段",
    async (t) => {
      const w = await world(t),
        trip = await w.createTrip(),
        stay = { name: "已有住宿", address: "已有地址" };
      await w.call("PUT", route(trip), { stay });
      await w.call("PUT", route(trip), {
        packing: [{ id: "charger", label: "充电器", packed: false }],
      });
      const state = await w.call("GET", route(trip));
      assert.deepEqual(state.stay, stay);
      assert.equal(state.packing[0].id, "charger");
    },
  ],
  STATE04: [
    "他人不能读取或覆盖行程附加状态",
    async (t) => {
      const w = await world(t),
        trip = await w.createTrip();
      error(
        await w.request("GET", route(trip), undefined, w.b.token),
        404,
        "NOT_FOUND",
      );
      error(
        await w.request(
          "PUT",
          route(trip),
          { stay: { name: "越权", address: "" } },
          w.b.token,
        ),
        404,
        "NOT_FOUND",
      );
      assert.equal((await w.call("GET", route(trip))).stay.name, "");
    },
  ],
  STATE05: [
    "并发保存不同状态字段不会互相覆盖",
    async (t) => {
      const w = await world(t),
        trip = await w.preparedTrip(),
        stay = { name: "并发住宿", address: "地址" },
        bookings = { [trip.planningInput.selectedPlaceIds[0]]: "pending" };
      const results = await Promise.all(
        [{ stay }, { bookings }].map((body) =>
          w.request("PUT", route(trip), body, w.a.token),
        ),
      );
      assert.deepEqual(
        results.map((r) => r.status),
        [200, 200],
      );
      const state = await w.call("GET", route(trip));
      assert.deepEqual(state.stay, stay);
      assert.deepEqual(state.bookings, bookings);
    },
  ],
  STATE06: [
    "重启真实应用后住宿和打包勾选仍保留",
    async (t) => {
      const w = await world(t),
        trip = await w.createTrip(),
        patch = {
          stay: { name: "重启住宿", address: "地址" },
          packing: [{ id: "coat", label: "外套", packed: true }],
        };
      await w.call("PUT", route(trip), patch);
      await w.restart();
      const state = await w.call("GET", route(trip));
      assert.deepEqual(state.stay, patch.stay);
      assert.deepEqual(state.packing, patch.packing);
    },
  ],
  STATE07: [
    "显式勾选到访幂等同步足迹且取消不影响独立到访",
    async (t) => {
      const w = await world(t),
        manual = await w.visit(),
        trip = await w.plannedTrip(),
        day = trip.days.find((d) => d.items.length > 0),
        key = day.date + ":" + day.items[0].placeId;
      const first = await w.call("PUT", route(trip), { visited: [key] });
      const id = first.footprints[key];
      assert.ok(id);
      const second = await w.call("PUT", route(trip), { visited: [key] });
      assert.equal(second.footprints[key], id);
      assert.ok((await w.footprints()).markers.some((m) => m.id === id));
      await w.call("PUT", route(trip), { visited: [] });
      const fp = await w.footprints();
      assert.ok(!fp.markers.some((m) => m.id === id));
      assert.ok(fp.markers.some((m) => m.id === manual.id));
    },
  ],
};
