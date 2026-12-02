import type { PackingSuggestion, PackingWeather, Trip, TripStay } from '@travel/shared' with {
  'resolution-mode': 'import',
};

export function buildPackingSuggestions(
  trip: Trip,
  places: { name: string; categories: string[] }[],
  stays: TripStay[],
  weather: PackingWeather,
): PackingSuggestion[] {
  const items = new Map<string, PackingSuggestion>();
  const add = (id: string, label: string, group: PackingSuggestion['group'], reason: string) => {
    const existing = items.get(id);
    if (existing) {
      if (!existing.reasons.includes(reason)) existing.reasons.push(reason);
    } else items.set(id, { id, label, group, reasons: [reason] });
  };
  add('identity', '身份证件', 'basics', '出行、入住和部分场馆核验需要。');
  add('power', '手机、充电器与充电宝', 'basics', '导航、联系与查看预约凭证时使用。');
  add('tickets', '车票、机票与预约凭证', 'basics', '出发前核对已购交通票及景点预约。');
  const input = trip.planningInput;
  if (input.startDate && input.endDate) {
    const length =
      Math.round((Date.parse(input.endDate) - Date.parse(input.startDate)) / 86400000) + 1;
    if (length >= 3)
      add('clothes', '换洗衣物与收纳袋', 'basics', `行程共 ${length} 天，按天数准备换洗物品。`);
    if (length >= 7)
      add('laundry', '便携洗衣用品', 'basics', `行程共 ${length} 天，可按需要安排中途洗衣。`);
    const months = new Set<number>();
    for (let offset = 0; offset < Math.min(length, 30); offset++)
      months.add(new Date(Date.parse(input.startDate) + offset * 86400000).getUTCMonth() + 1);
    if ([...months].some((month) => [12, 1, 2].includes(month)))
      add('warm', '保暖衣物', 'season', '行程涉及冬季月份，衣物厚度请结合目的地实际气温调整。');
    if ([...months].some((month) => [6, 7, 8].includes(month)))
      add('sun', '遮阳帽与防晒用品', 'season', '行程涉及夏季月份，户外活动可按需要准备。');
    if ([...months].some((month) => [3, 4, 5, 9, 10, 11].includes(month)))
      add('layers', '方便增减的外套', 'season', '行程涉及春秋月份，出发前结合当地预报选择衣物。');
  }
  const outdoor = places.find(
    (place) =>
      place.categories.includes('nature') || /长城|登山|徒步|森林|郊野|公园/.test(place.name),
  );
  const activity = trip.activities ?? [];
  const outdoorActivity = activity.find((item) =>
    /徒步|登山|骑行|露营|爬山/.test(item.title + ' ' + item.placeName + ' ' + item.notes),
  );
  if (outdoor || outdoorActivity) {
    const reason = outdoor
      ? `已选景点包含「${outdoor.name}」，建议准备适合步行的物品。`
      : `活动「${outdoorActivity!.title}」涉及户外出行。`;
    add('shoes', '舒适的步行鞋', 'itinerary', reason);
    add('water', '随身水杯', 'itinerary', reason);
  }
  const waterActivity = activity.find((item) =>
    /游泳|温泉|潜水|漂流|水上乐园/.test(item.title + ' ' + item.placeName + ' ' + item.notes),
  );
  const waterPlace = places.find((place) => /温泉|水上乐园|漂流/.test(place.name));
  if (waterActivity || waterPlace)
    add(
      'swim',
      '泳衣与防水收纳袋',
      'itinerary',
      `行程含「${waterActivity?.title ?? waterPlace!.name}」，若计划下水可提前准备。`,
    );
  const camping = activity.find((item) => /露营|帐篷/.test(item.title + ' ' + item.notes));
  if (camping)
    add(
      'camp-light',
      '小型照明工具',
      'itinerary',
      `活动「${camping.title}」包含露营安排，请确认场地提供的装备。`,
    );
  if (stays.length) {
    add(
      'toiletries',
      '洗漱包与个人护理用品',
      'stay',
      `已记录 ${stays.length} 段住宿，可自备常用物品；酒店提供哪些用品请提前确认。`,
    );
    if (stays.length > 1)
      add(
        'hotel-docs',
        '住宿预订确认信息',
        'stay',
        '行程安排了多段住宿，提前整理各次入住与退房信息。',
      );
    if (stays.some((stay) => /民宿|青旅|青年旅舍|露营/.test(stay.name)))
      add('slippers', '便携拖鞋', 'stay', '住宿名称包含民宿、青旅或露营，用品配备请向住宿方确认。');
  }
  if (input.transportMode === 'transit')
    add('transit', '交通卡或乘车码', 'itinerary', '当前行程使用公共交通，出发前确认当地乘车方式。');
  if (input.transportMode === 'driving')
    add(
      'driving',
      '驾驶证及车辆相关证件',
      'itinerary',
      '当前行程选择自驾，请按实际驾驶安排核对证件。',
    );
  if (weather.status === 'available') {
    const rainy = weather.days.find((day) =>
      /雨|雪|雷/.test(day.dayWeather + ' ' + day.nightWeather),
    );
    if (rainy)
      add(
        'rain',
        '雨伞或便携雨衣',
        'weather',
        `${rainy.date} 高德预报：${rainy.dayWeather} / ${rainy.nightWeather}。`,
      );
    const cold = weather.days.find((day) => day.low <= 8);
    if (cold) add('warm', '保暖衣物', 'weather', `${cold.date} 高德预报最低气温 ${cold.low}℃。`);
    const hot = weather.days.find((day) => day.high >= 28);
    if (hot) {
      add('sun', '遮阳帽与防晒用品', 'weather', `${hot.date} 高德预报最高气温 ${hot.high}℃。`);
      add('water', '随身水杯', 'weather', '短期预报中有较热天气，注意准备饮水。');
    }
    const changes = weather.days.find((day) => day.high - day.low >= 10);
    if (changes)
      add(
        'layers',
        '方便增减的外套',
        'weather',
        `${changes.date} 高德预报温差为 ${changes.high - changes.low}℃。`,
      );
  }
  return [...items.values()];
}
