const test = require('node:test');
const assert = require('node:assert/strict');
const {
  collectStops,
  classifyStops,
  matchCandidate,
  hasDateDrift,
  toPublicStop,
  summarize,
  footprintInputForStop,
  locationForStop,
} = require('../dist/trips/trip-footprint-rules.js');

const CITY = {
  cityName: '杭州',
  cityAdcode: '330100',
  provinceName: '浙江省',
  provinceAdcode: '330000',
};

function place(id, name, longitude, latitude, poiId = null) {
  return {
    id,
    name,
    address: `${name}地址`,
    longitude,
    latitude,
    poiId,
    cityName: CITY.cityName,
    cityAdcode: CITY.cityAdcode,
    provinceName: CITY.provinceName,
    provinceAdcode: CITY.provinceAdcode,
  };
}

const PLACES = new Map([
  ['p1', place('p1', '西湖', 120.1551, 30.2741)],
  ['p2', place('p2', '灵隐寺', 120.1022, 30.2407)],
]);

function trip(overrides = {}) {
  return {
    id: 't1',
    ownerId: 'u1',
    title: '杭州三日',
    revision: 3,
    status: 'planned',
    planningInput: {
      cityId: 'city',
      startDate: '2026-11-28',
      endDate: '2026-11-29',
      themes: ['nature'],
      pace: 'standard',
      transportMode: 'walking',
      selectedPlaceIds: ['p1', 'p2'],
    },
    days: [
      {
        date: '2026-11-28',
        items: [
          {
            placeId: 'p1',
            position: 0,
            startTime: '09:00',
            durationMinutes: 120,
            travelMinutesFromPrevious: 0,
            travelTimeSource: 'none',
            reason: '规则排程',
          },
        ],
      },
      {
        date: '2026-11-29',
        items: [
          {
            placeId: 'p2',
            position: 0,
            startTime: '10:00',
            durationMinutes: 90,
            travelMinutesFromPrevious: 20,
            travelTimeSource: 'estimate',
            reason: '规则排程',
          },
        ],
      },
    ],
    activities: [
      {
        id: 'a1',
        title: '夜游湖滨',
        notes: '',
        date: '2026-11-29',
        startTime: '20:00',
        durationMinutes: 60,
        poiId: 'B0FFG12345',
        placeName: '湖滨步行街',
        address: '湖滨路',
        coordinates: { longitude: 120.16, latitude: 30.25, coordinateSystem: 'GCJ-02' },
        source: 'amap',
      },
    ],
    createdAt: '2026-11-20T00:00:00.000Z',
    updatedAt: '2026-11-20T00:00:00.000Z',
    ...overrides,
  };
}

test('collectStops merges catalog places and activities with trip city adcodes', () => {
  const stops = collectStops(trip(), PLACES, CITY);
  assert.equal(stops.length, 3);
  assert.deepEqual(
    stops.map((stop) => [stop.kind, stop.id, stop.date, stop.name, stop.title]),
    [
      ['place', 'p1', '2026-11-28', '西湖', '西湖'],
      ['place', 'p2', '2026-11-29', '灵隐寺', '灵隐寺'],
      ['activity', 'a1', '2026-11-29', '湖滨步行街', '夜游湖滨'],
    ],
  );
  assert.equal(stops[0].catalogPlaceId, 'p1');
  assert.equal(stops[0].poiId, null);
  assert.equal(stops[2].catalogPlaceId, null);
  assert.equal(stops[2].poiId, 'B0FFG12345');
  for (const stop of stops) {
    assert.equal(stop.cityAdcode, '330100');
    assert.equal(stop.provinceAdcode, '330000');
    assert.equal(stop.cityName, '杭州');
    assert.equal(stop.provinceName, '浙江省');
    assert.equal(stop.missing, false);
  }
});

test('collectStops marks places that are no longer in the catalog', () => {
  const stops = collectStops(trip(), new Map([['p1', PLACES.get('p1')]]), CITY);
  assert.equal(stops.length, 3);
  const missing = stops.find((stop) => stop.id === 'p2');
  assert.equal(missing.missing, true);
  assert.equal(missing.name, '');
});

test('classifyStops prefers links, then missing, then future, then existing footprints', () => {
  const stops = collectStops(trip(), PLACES, CITY);
  const candidates = [
    {
      id: 'f1',
      recordedOn: '2026-11-28',
      catalogPlaceId: 'p1',
      poiId: null,
      placeName: '西湖',
      longitude: 120.1551,
      latitude: 30.2741,
      hasMedia: false,
      hasJournal: false,
    },
    {
      id: 'f2',
      recordedOn: '2026-11-29',
      catalogPlaceId: null,
      poiId: 'B0FFG12345',
      placeName: '湖滨步行街',
      longitude: 120.16,
      latitude: 30.25,
      hasMedia: false,
      hasJournal: false,
    },
  ];
  const links = [{ kind: 'place', stopId: 'p1', footprintId: 'f1' }];

  const classified = classifyStops(stops, '2026-11-29', links, candidates);
  assert.deepEqual(
    classified.map((item) => item.state),
    ['linked', 'create', 'existing'],
  );
  assert.equal(classified[0].candidate.id, 'f1');
  assert.equal(classified[1].candidate, null);
  assert.equal(classified[2].candidate.id, 'f2');

  const future = classifyStops(stops, '2026-11-27', links, candidates);
  assert.deepEqual(
    future.map((item) => item.state),
    ['linked', 'future', 'future'],
  );

  const missing = classifyStops(
    collectStops(trip(), new Map([['p1', PLACES.get('p1')]]), CITY),
    '2026-11-29',
    [],
    [],
  );
  assert.deepEqual(
    missing.map((item) => item.state),
    ['create', 'missing', 'create'],
  );
});

test('matchCandidate uses catalog id, then POI id, then name and nearby coordinates', () => {
  const [scenic, , activity] = collectStops(trip(), PLACES, CITY);
  const base = {
    id: 'f',
    recordedOn: scenic.date,
    catalogPlaceId: null,
    poiId: null,
    placeName: '西湖',
    longitude: 120.1551,
    latitude: 30.2741,
    hasMedia: false,
    hasJournal: false,
  };
  assert.equal(matchCandidate(scenic, [{ ...base, catalogPlaceId: 'p1' }]).catalogPlaceId, 'p1');
  assert.equal(
    matchCandidate(activity, [
      { ...base, poiId: 'B0FFG12345', placeName: '别的名字', recordedOn: activity.date },
    ]).poiId,
    'B0FFG12345',
  );
  assert.equal(matchCandidate(scenic, [{ ...base, longitude: 120.15521 }]).id, 'f');
  assert.equal(matchCandidate(scenic, [{ ...base, longitude: 120.2 }]), null);
  assert.equal(matchCandidate(scenic, [{ ...base, recordedOn: '2026-11-27' }]), null);
});

test('hasDateDrift only reports linked stops whose footprint date differs', () => {
  const stops = collectStops(trip(), PLACES, CITY);
  const candidates = [
    {
      id: 'f1',
      recordedOn: '2026-11-27',
      catalogPlaceId: 'p1',
      poiId: null,
      placeName: '西湖',
      longitude: 120.1551,
      latitude: 30.2741,
      hasMedia: false,
      hasJournal: false,
    },
  ];
  const linked = classifyStops(
    stops.slice(0, 1),
    '2026-11-29',
    [{ kind: 'place', stopId: 'p1', footprintId: 'f1' }],
    candidates,
  )[0];
  assert.equal(hasDateDrift(linked), true);
  assert.deepEqual(toPublicStop(linked), {
    kind: 'place',
    id: 'p1',
    date: '2026-11-28',
    name: '西湖',
    state: 'linked',
    dateDrift: true,
  });

  const noDrift = classifyStops(
    stops.slice(0, 1),
    '2026-11-29',
    [{ kind: 'place', stopId: 'p1', footprintId: 'f1' }],
    [{ ...candidates[0], recordedOn: '2026-11-28' }],
  )[0];
  assert.equal(hasDateDrift(noDrift), false);
  assert.deepEqual(Object.keys(toPublicStop(noDrift)).includes('dateDrift'), false);
});

test('summarize counts every state and keeps the stop order', () => {
  const stops = collectStops(trip(), PLACES, CITY);
  const classified = classifyStops(
    [...stops, { ...stops[0], id: 'p9', date: '2026-12-05', catalogPlaceId: 'p9' }],
    '2026-11-29',
    [{ kind: 'place', stopId: 'p1', footprintId: 'f1' }],
    [
      {
        id: 'f1',
        recordedOn: '2026-11-28',
        catalogPlaceId: 'p1',
        poiId: null,
        placeName: '西湖',
        longitude: 120.1551,
        latitude: 30.2741,
        hasMedia: false,
        hasJournal: false,
      },
    ],
  );
  const overview = summarize('t1', classified);
  assert.equal(overview.total, 4);
  assert.equal(overview.linked, 1);
  assert.equal(overview.create, 2);
  assert.equal(overview.future, 1);
  assert.equal(overview.existing, 0);
  assert.equal(overview.missing, 0);
  assert.deepEqual(
    overview.stops.map((stop) => stop.state),
    ['linked', 'create', 'create', 'future'],
  );
});

test('footprintInputForStop and locationForStop produce map-ready fields', () => {
  const [scenic, , activity] = collectStops(trip(), PLACES, CITY);
  const input = footprintInputForStop(scenic, '杭州三日');
  assert.deepEqual(input, {
    longitude: 120.1551,
    latitude: 30.2741,
    coordinateSystem: 'GCJ-02',
    recordedOn: '2026-11-28',
    text: '来自行程「杭州三日」',
    title: '西湖',
    tags: ['杭州三日'],
  });
  const withPoi = footprintInputForStop(activity, 'x'.repeat(80));
  assert.equal(withPoi.poiId, 'B0FFG12345');
  assert.equal(withPoi.title, '夜游湖滨');
  assert.equal(withPoi.text, `来自行程「${'x'.repeat(60)}」`);

  const location = locationForStop(activity);
  assert.equal(location.placeName, '湖滨步行街');
  assert.equal(location.placeAddress, '湖滨路');
  assert.equal(location.poiId, 'B0FFG12345');
  assert.equal(location.cityAdcode, '330100');
  assert.equal(location.provinceAdcode, '330000');
  assert.equal(location.mapLongitude, 120.16);
  assert.equal(location.mapLatitude, 30.25);
  assert.equal(location.coordinateSystem, 'GCJ-02');
});
