import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const catalog = require('@travel/shared/beijing-catalog.json');
const { scheduleGroups } = require('@travel/shared/recommendation-engine');

const date = '2026-11-10';
const selected = [catalog.places[1].id, catalog.places[0].id];
const input = {
  cityId: catalog.city.id,
  startDate: date,
  endDate: date,
  themes: [],
  pace: 'standard',
  transport: 'transit',
  selectedPlaceIds: selected,
};
const groups = [{ date, placeIds: selected }];

test('生成行程时可按景点覆盖建议游览时长，并顺延后续开始时间', () => {
  const base = scheduleGroups(catalog.places, input, groups);
  const custom = scheduleGroups(catalog.places, input, groups, {
    [selected[0]]: 60,
  });
  assert.equal(base.unassignedPlaceIds.length, 0);
  assert.equal(custom.unassignedPlaceIds.length, 0);
  const baseItems = base.days[0].items;
  const customItems = custom.days[0].items;
  assert.equal(baseItems[0].durationMinutes, catalog.places[1].suggestedDurationMinutes);
  assert.equal(customItems[0].durationMinutes, 60);
  const shift =
    Number(customItems[1].startTime.slice(0, 2)) * 60 +
    Number(customItems[1].startTime.slice(3)) -
    (Number(baseItems[1].startTime.slice(0, 2)) * 60 + Number(baseItems[1].startTime.slice(3)));
  assert.equal(shift, 60 - catalog.places[1].suggestedDurationMinutes);
});

test('非法游览时长不会覆盖目录建议时长', () => {
  const plan = scheduleGroups(catalog.places, input, groups, {
    [selected[0]]: 0,
    [selected[1]]: 9999,
  });
  for (const item of plan.days[0].items) {
    const place = catalog.places.find((entry) => entry.id === item.placeId);
    assert.equal(item.durationMinutes, place.suggestedDurationMinutes);
  }
});
