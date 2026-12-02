const test = require('node:test');
const assert = require('node:assert/strict');
const { buildPackingSuggestions } = require('../dist/trips/packing-rules');
const { PackingWeatherService } = require('../dist/trips/packing-weather.service');
const { packingAddInput } = require('../dist/trips/trip-packing.controller');
const { packingReminderInput } = require('../dist/trips/packing-reminder');
test('打包提醒拒绝过去时间、无时区和伪造字段，允许关闭', () => {
  for (const value of [
    { enabled: true, remindAt: null },
    { enabled: true, remindAt: '2000-01-01T00:00:00Z' },
    { enabled: true, remindAt: '2026-12-31T12:00' },
    { enabled: true, remindAt: 'invalid' },
    { enabled: false, remindAt: null, ownerId: 'other' },
  ])
    assert.throws(() => packingReminderInput(value));
  assert.deepEqual(packingReminderInput({ enabled: false, remindAt: null }), {
    enabled: false,
    remindAt: null,
  });
  assert.equal(
    packingReminderInput({ enabled: true, remindAt: new Date(Date.now() + 60000).toISOString() })
      .enabled,
    true,
  );
});
const empty = {
  status: 'out_of_range',
  source: null,
  checkedAt: null,
  reportTime: null,
  days: [],
  message: '暂无预报',
};
const trip = () => ({
  planningInput: {
    startDate: '2027-07-01',
    endDate: '2027-07-08',
    transportMode: 'walking',
    themes: [],
    selectedPlaceIds: [],
  },
  activities: [],
});
test('行李规则根据出游月份、景点、活动和住宿给出原因，读取不修改上下文', () => {
  const current = trip();
  current.activities = [
    { title: '温泉体验', placeName: '温泉馆', notes: '' },
    { title: '山间露营', placeName: '营地', notes: '帐篷' },
  ];
  const places = [{ name: '八大处公园', categories: ['nature'] }];
  const stays = [
    { name: '青旅', checkInDate: '2027-07-01' },
    { name: '酒店', checkInDate: '2027-07-04' },
  ];
  const before = JSON.stringify([current, places, stays]);
  const list = buildPackingSuggestions(current, places, stays, empty);
  for (const id of [
    'identity',
    'power',
    'clothes',
    'laundry',
    'sun',
    'shoes',
    'water',
    'swim',
    'camp-light',
    'toiletries',
    'hotel-docs',
    'slippers',
  ])
    assert.ok(
      list.some((item) => item.id === id),
      id,
    );
  assert.ok(!list.some((item) => item.id === 'warm'));
  assert.ok(list.find((item) => item.id === 'shoes').reasons[0].includes('八大处公园'));
  assert.equal(JSON.stringify([current, places, stays]), before);
});
test('季节提示不冒充天气；实际短期预报驱动雨具与温差建议，并合并重复物品', () => {
  const current = trip();
  current.planningInput.startDate = '2026-12-02';
  current.planningInput.endDate = '2026-12-03';
  const dry = buildPackingSuggestions(current, [], [], empty);
  assert.ok(!dry.some((item) => item.id === 'rain'));
  const rainy = buildPackingSuggestions(current, [], [], {
    ...empty,
    status: 'available',
    source: 'amap',
    days: [{ date: '2026-12-02', dayWeather: '小雨', nightWeather: '阴', high: 16, low: 3 }],
  });
  assert.ok(rainy.some((item) => item.id === 'rain'));
  assert.ok(rainy.some((item) => item.id === 'layers'));
  assert.equal(rainy.filter((item) => item.id === 'warm').length, 1);
  assert.equal(rainy.find((item) => item.id === 'warm').reasons.length, 2);
  assert.equal(
    dry.some((item) => item.id === 'toiletries'),
    false,
  );
});
test('行李加入接口拒绝伪造物品、重复建议与超长名称', () => {
  for (const input of [
    {},
    { suggestionIds: ['identity', 'identity'] },
    { suggestionIds: ['../x'] },
    { label: 'x'.repeat(61) },
    { label: '   ' },
    { ownerId: 'other', label: 'x' },
    { items: [{ label: '假建议' }] },
  ])
    assert.throws(() => packingAddInput(input));
  assert.deepEqual(packingAddInput({ suggestionIds: ['identity'] }), {
    suggestionIds: ['identity'],
    label: undefined,
  });
});
test('天气缺少Key、超出日期范围、失败响应均降级，不产生虚构天气', async () => {
  const now = new Date();
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const original = global.fetch;
  let calls = 0;
  try {
    global.fetch = async () => {
      calls++;
      throw Error('offline secret-key');
    };
    const offline = new PackingWeatherService({ values: { amapWebServiceKey: '' } });
    assert.equal((await offline.forecast('110100', today, today)).status, 'not_configured');
    const service = new PackingWeatherService({ values: { amapWebServiceKey: 'private-key' } });
    const future = new Date(now.getTime() + 10 * 86400000).toISOString().slice(0, 10);
    assert.equal((await service.forecast('110100', future, future)).status, 'out_of_range');
    assert.equal(calls, 0);
    const result = await service.forecast('110100', today, today);
    assert.equal(result.status, 'unavailable');
    assert.deepEqual(result.days, []);
    assert.ok(!JSON.stringify(result).includes('private-key'));
  } finally {
    global.fetch = original;
  }
});
test('天气只使用匹配城市与行程日期的有效预报，同城并发调用共享缓存', async () => {
  const original = global.fetch;
  const now = new Date();
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const shanghai = new Date(now.getTime() + 8 * 3600000)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ');
  let calls = 0;
  try {
    global.fetch = async () => {
      calls++;
      return {
        ok: true,
        json: async () => ({
          status: '1',
          forecasts: [
            {
              adcode: '110000',
              reporttime: shanghai,
              casts: [
                {
                  date: today,
                  dayweather: '小雨',
                  nightweather: '阴',
                  daytemp: '12',
                  nighttemp: '3',
                },
                { date: today, dayweather: '晴', nightweather: '晴', daytemp: '', nighttemp: null },
                {
                  date: '2030-12-31',
                  dayweather: '晴',
                  nightweather: '晴',
                  daytemp: '20',
                  nighttemp: '10',
                },
              ],
            },
          ],
        }),
      };
    };
    const service = new PackingWeatherService({ values: { amapWebServiceKey: 'test-private' } });
    const results = await Promise.all([
      service.forecast('110100', today, today),
      service.forecast('110100', today, today),
    ]);
    assert.equal(calls, 1);
    assert.equal(results[0].status, 'available');
    assert.equal(results[0].days.length, 1);
    assert.equal(results[0].days[0].date, today);
    const other = new PackingWeatherService({ values: { amapWebServiceKey: 'test-private' } });
    assert.equal((await other.forecast('330100', today, today)).status, 'unavailable');
  } finally {
    global.fetch = original;
  }
});
