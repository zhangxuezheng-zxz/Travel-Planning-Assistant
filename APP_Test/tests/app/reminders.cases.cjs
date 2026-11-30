const assert = require("node:assert/strict");
const { frontend } = require("./support/frontend.cjs");
const load = () => frontend("features/trip-create/trip-reminders.ts");
const trip = () => ({
  id: "40000000-0000-4000-8000-000000000001",
  destination: "杭州",
  startDate: "2026-12-15",
  endDate: "2026-12-17",
  themes: ["nature"],
  transport: "transit",
});
module.exports = {
  LUG01: [
    "关闭出行提醒不生成任何日历事件",
    () => {
      const m = load(),
        settings = { ...m.defaultReminderSettings("transit"), enabled: false };
      assert.deepEqual(m.buildReminders(trip(), settings), []);
    },
  ],
  LUG02: [
    "上海日期在UTC跨日边界保持当地日期",
    () => {
      const m = load();
      assert.equal(
        m.shanghaiDate(new Date("2026-11-30T16:01:00Z")),
        "2026-12-01",
      );
      assert.equal(m.shiftDate("2027-01-01", -1), "2026-12-31");
    },
  ],
  LUG03: [
    "去返程购票提醒分别按各自日期提前十四天",
    () => {
      const m = load(),
        events = m.buildReminders(trip(), {
          ...m.defaultReminderSettings("transit"),
          train: true,
          flight: false,
          saleTime: "10:00",
        });
      assert.equal(
        events.find((e) => e.kind === "ticket-out").due,
        "2026-12-01T02:00:00.000Z",
      );
      assert.equal(
        events.find((e) => e.kind === "ticket-back").due,
        "2026-12-03T02:00:00.000Z",
      );
      assert.ok(events.every((e) => e.tripId === trip().id));
    },
  ],
  LUG04: [
    "出发前提醒正确应用用户设置的提前小时数",
    () => {
      const m = load(),
        events = m.buildReminders(trip(), {
          ...m.defaultReminderSettings("walking"),
          departureTime: "08:00",
          departureLeadHours: 2,
        });
      assert.equal(
        events.find((e) => e.kind === "departure").due,
        "2026-12-14T22:00:00.000Z",
      );
      assert.equal(new Set(events.map((e) => e.id)).size, events.length);
    },
  ],
  LUG05: [
    "日历导出正确转义文本而不能注入额外事件",
    () => {
      const m = load(),
        events = m.buildReminders(trip(), m.defaultReminderSettings("walking"));
      events[0].title = "杭州\nBEGIN:VEVENT\nSUMMARY:伪造,;\\";
      const ics = m.calendarFile(events, new Date("2026-11-30T00:00:00Z"));
      assert.ok(ics.startsWith("BEGIN:VCALENDAR"));
      assert.ok(ics.includes("END:VCALENDAR"));
      assert.equal(
        ics.split(/\r?\n/).filter((line) => line === "BEGIN:VEVENT").length,
        events.length,
      );
      assert.ok(ics.includes("\\nBEGIN:VEVENT"));
    },
  ],
  LUG06: [
    "季节行李建议包含理由且编号唯一并随季节变化",
    () => {
      const m = load(),
        winter = m.packingSuggestions(trip(), new Date("2026-11-30T00:00:00Z")),
        summer = m.packingSuggestions(
          { ...trip(), startDate: "2026-07-15", endDate: "2026-07-17" },
          new Date("2026-06-30T00:00:00Z"),
        );
      assert.ok(winter.length > 0);
      assert.equal(new Set(winter.map((x) => x.id)).size, winter.length);
      for (const item of winter) {
        assert.ok(item.title);
        assert.ok(item.reason);
      }
      assert.notDeepEqual(winter, summer);
    },
  ],
};
