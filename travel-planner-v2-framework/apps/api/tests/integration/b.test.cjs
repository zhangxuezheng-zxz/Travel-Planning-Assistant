require('reflect-metadata');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readdirSync } = require('node:fs');
const { resolve } = require('node:path');
const { Client } = require('pg');
const { runner } = require('node-pg-migrate');
const { Module } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { seedB } = require('../../scripts/seed-b.cjs');
const { testDatabaseUrl } = require('../../scripts/test-integration-b.cjs');
const { BModule } = require('../../dist/b/b.module.js');
const { B_AUTHENTICATOR } = require('../../dist/b/identity.js');
const { BConfig, readBConfig } = require('../../dist/b/config.js');
const { PlacesService } = require('../../dist/places/places.service.js');
const { AmapClient } = require('../../dist/integrations/amap/amap.client.js');
const {
  PROPOSAL_READER,
  RecommendationsService,
} = require('../../dist/recommendations/recommendations.service.js');
const fixture = require('../../../../docs/examples/demo-scenario.json');
const expanded = require('../../migrations/data/catalog-20261201.json');
const fixtureCityCode = fixture.destinations[1].adcode;
const expandedFixtureCity = expanded.places.filter((p) => p.cityAdcode === fixtureCityCode);
const expectedCityTotal = fixture.places.length + expandedFixtureCity.length;

test('real PostgreSQL: migrations, idempotent seed, directory SQL, HTTP persistence and reconnect ownership', async (t) => {
  const url = new URL(testDatabaseUrl(process.env.TEST_DATABASE_URL));
  const schema = `b_it_${randomUUID().replaceAll('-', '')}`;
  const admin = new Client({ connectionString: url.toString() });
  await admin.connect();
  const oldDatabase = process.env.DATABASE_URL;
  let app;
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`);
    await admin.query(`SET search_path TO "${schema}", public`);
    const migrationOptions = {
      dbClient: admin,
      dir: resolve(__dirname, '../../migrations'),
      direction: 'up',
      schema,
      migrationsSchema: schema,
      migrationsTable: 'pgmigrations',
      log: () => {},
    };
    await t.test('upgrade an original-schema database via forward migrations', async () => {
      await runner({ ...migrationOptions, count: 1 });
      assert.ok((await admin.query("SELECT to_regclass('users') AS name")).rows[0].name);
      assert.equal((await admin.query("SELECT to_regclass('places') AS name")).rows[0].name, null);
      await runner(migrationOptions);
      const expected = readdirSync(migrationOptions.dir)
        .filter((name) => name.endsWith('.js'))
        .map((name) => name.slice(0, -3))
        .sort();
      assert.deepEqual(
        (await admin.query('SELECT name FROM pgmigrations ORDER BY name')).rows.map(
          (row) => row.name,
        ),
        expected,
      );
      await runner(migrationOptions);
    });
    await t.test('seed twice without duplicates and keep user creation separate', async () => {
      await seedB(admin);
      await seedB(admin);
      assert.equal(
        (
          await admin.query('SELECT count(*) FROM places WHERE city_id=$1', [
            fixture.destinations[1].id,
          ])
        ).rows[0].count,
        String(expectedCityTotal),
      );
      assert.deepEqual(
        (
          await admin.query(
            'SELECT id,adcode FROM destinations WHERE adcode=ANY($1) ORDER BY adcode',
            [fixture.destinations.map((d) => d.adcode)],
          )
        ).rows,
        fixture.destinations.map(({ id, adcode }) => ({ id, adcode })),
      );
      assert.equal((await admin.query('SELECT count(*) FROM users')).rows[0].count, '0');
      for (const [name, actor] of Object.entries(fixture.actors))
        await admin.query('INSERT INTO users (id,email) VALUES ($1,$2)', [
          actor.userId,
          `${name}@b-test.invalid`,
        ]);
    });
    url.searchParams.set('options', `-c search_path=${schema},public`);
    process.env.DATABASE_URL = url.toString();
    class TestRoot {}
    Module({
      imports: [
        BModule.register({
          providers: [
            { provide: BConfig, useValue: { values: readBConfig({}) } },
            {
              provide: B_AUTHENTICATOR,
              useValue: {
                authenticate: async (header) =>
                  header === 'Bearer integration-only' ? fixture.actors.primary : null,
              },
            },
            {
              provide: AmapClient,
              useValue: {
                route: async () => 45,
                reverse: async () => ({
                  placeName: '测试地点',
                  adcode: '330106',
                  cityCode: '0571',
                }),
              },
            },
          ],
        }),
      ],
    })(TestRoot);
    const start = async () => {
      const server = await NestFactory.create(TestRoot, { logger: false });
      server.setGlobalPrefix('api');
      await server.listen(0, '127.0.0.1');
      return server;
    };
    app = await start();
    await t.test(
      'real directory filtering and stable ranking happen before pagination',
      async () => {
        const places = app.get(PlacesService);
        const result = await places.places({
          cityId: fixture.destinations[1].id,
          themes: 'art',
          pageSize: '1',
        });
        assert.equal(result.items[0].id, fixture.places[2].id);
        assert.equal(result.total, expectedCityTotal);
        assert.equal(
          (await places.places({ cityId: fixture.destinations[1].id, category: 'history' })).total,
          fixture.places.filter((p) => p.categories.includes('history')).length +
            expandedFixtureCity.filter((p) => p.categories.includes('history')).length,
        );
        assert.equal(
          (await places.places({ cityId: fixture.destinations[1].id, keyword: "%' OR 1=1 --" }))
            .total,
          0,
        );
        const empty = await places.places({ cityId: fixture.destinations[1].id, page: '100' });
        assert.deepEqual(empty.items, []);
        assert.equal(empty.total, expectedCityTotal);
        assert.equal((await places.cityForAdminCode('330106')).adcode, '330100');
        assert.equal((await places.cityForAdminCode('110108')).adcode, '110100');
        assert.equal(await places.cityForAdminCode('999999'), null);
        assert.equal(await places.getRouteCityCode(fixture.destinations[1].id), '0571');
        const children = await places.destinations({
          level: 'city',
          parentId: fixture.destinations[0].id,
          keyword: '杭州',
        });
        assert.deepEqual(
          children.items.map((row) => row.id),
          [fixture.destinations[1].id],
        );
      },
    );
    let saved;
    await t.test(
      'authenticated HTTP proposal generation persists without touching formal trips',
      async () => {
        const response = await fetch(`${await app.getUrl()}/api/recommendations/itinerary`, {
          method: 'POST',
          headers: { authorization: 'Bearer integration-only', 'content-type': 'application/json' },
          body: JSON.stringify(fixture.requests.recommendationRequest),
        });
        assert.equal(response.status, 200);
        saved = await response.json();
        assert.equal(saved.days.length, 2);
        assert.equal(
          (await admin.query('SELECT count(*) FROM recommendation_proposals')).rows[0].count,
          '1',
        );
        assert.equal((await admin.query('SELECT count(*) FROM trips')).rows[0].count, '0');
      },
    );
    await app.close();
    app = await start();
    await t.test('new app/pool reads saved proposals; cross-user reads return 404', async () => {
      const reader = app.get(PROPOSAL_READER);
      assert.deepEqual(
        await reader.getOwnedProposal(saved.proposalId, fixture.actors.primary.userId),
        saved,
      );
      await assert.rejects(
        reader.getOwnedProposal(saved.proposalId, fixture.actors.other.userId),
        (e) => e.getStatus() === 404,
      );
      const before = (await admin.query('SELECT count(*) FROM recommendation_proposals')).rows[0]
        .count;
      await assert.rejects(
        app.get(RecommendationsService).generate(
          {
            ...fixture.requests.recommendationRequest,
            selectedPlaceIds: [fixture.actors.other.userId],
          },
          fixture.actors.primary.userId,
        ),
      );
      assert.equal(
        (await admin.query('SELECT count(*) FROM recommendation_proposals')).rows[0].count,
        before,
      );
    });
    await t.test(
      'no-key HTTP generation uses real B geo fallback and persists a two-day demo',
      async () => {
        class NoKeyRoot {}
        Module({
          imports: [
            BModule.register({
              providers: [
                { provide: BConfig, useValue: { values: readBConfig({}) } },
                {
                  provide: B_AUTHENTICATOR,
                  useValue: {
                    authenticate: async (header) =>
                      header === 'Bearer integration-only' ? fixture.actors.primary : null,
                  },
                },
              ],
            }),
          ],
        })(NoKeyRoot);
        const noKeyApp = await NestFactory.create(NoKeyRoot, { logger: false });
        noKeyApp.setGlobalPrefix('api');
        await noKeyApp.listen(0, '127.0.0.1');
        try {
          const response = await fetch(`${await noKeyApp.getUrl()}/api/recommendations/itinerary`, {
            method: 'POST',
            headers: {
              authorization: 'Bearer integration-only',
              'content-type': 'application/json',
            },
            body: JSON.stringify(fixture.requests.recommendationRequest),
          });
          assert.equal(response.status, 200);
          const result = await response.json();
          assert.deepEqual(
            result.days.map((d) => d.items.length),
            [2, 1],
          );
          assert.equal(result.unassignedPlaceIds.length, 0);
          assert.ok(result.warnings.some((w) => w.code === 'ROUTE_ESTIMATED'));
          assert.ok(result.warnings.some((w) => w.code === 'GEO_CLUSTERED'));
          assert.deepEqual(
            await noKeyApp
              .get(PROPOSAL_READER)
              .getOwnedProposal(result.proposalId, fixture.actors.primary.userId),
            result,
          );
        } finally {
          await noKeyApp.close();
        }
      },
    );
    await t.test(
      'database constraints enforce real foreign keys and owner deletion cascades',
      async () => {
        await assert.rejects(
          admin.query('UPDATE places SET city_id=$1 WHERE id=$2', [
            randomUUID(),
            fixture.places[0].id,
          ]),
        );
        await admin.query('DELETE FROM users WHERE id=$1', [fixture.actors.primary.userId]);
        assert.equal(
          (await admin.query('SELECT count(*) FROM recommendation_proposals')).rows[0].count,
          '0',
        );
      },
    );
  } finally {
    if (app) await app.close();
    if (oldDatabase === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = oldDatabase;
    await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await admin.end();
  }
});

test('national migration and reseeding preserve pre-existing Hangzhou IDs and trip references', async () => {
  const client = new Client({ connectionString: testDatabaseUrl(process.env.TEST_DATABASE_URL) });
  const schema = `hz_upgrade_${randomUUID().replaceAll('-', '')}`;
  const dir = resolve(__dirname, '../../migrations');
  const prior = readdirSync(dir).filter(
    (name) => name.endsWith('.js') && name < '202611290002_national_destinations.js',
  ).length;
  await client.connect();
  try {
    await client.query(`CREATE SCHEMA "${schema}"`);
    const options = {
      dbClient: client,
      dir,
      schema,
      migrationsSchema: schema,
      direction: 'up',
      log: () => {},
    };
    await runner({ ...options, count: prior });
    await client.query(`SET search_path TO "${schema}", public`);
    const province = randomUUID(),
      city = randomUUID(),
      owner = randomUUID();
    await client.query(
      `INSERT INTO destinations(id,name,level,parent_id,adcode) VALUES ($1,'Legacy Zhejiang','province',null,'330000'),($2,'Legacy Hangzhou','city',$1,'330100')`,
      [province, city],
    );
    await seedB(client);
    await client.query('INSERT INTO users(id,email) VALUES($1,$2)', [
      owner,
      'hz-upgrade@example.invalid',
    ]);
    const {
      rows: [trip],
    } = await client.query(
      "INSERT INTO trips(owner_id,title,city_id) VALUES($1,'Existing trip',$2) RETURNING *",
      [owner, city],
    );
    const placeId = fixture.places[0].id;
    await client.query(
      'INSERT INTO trip_selections(trip_id,city_id,place_id,position) VALUES($1,$2,$3,0)',
      [trip.id, city, placeId],
    );
    const snapshot = async () =>
      (
        await client.query(
          `SELECT to_jsonb(t) - 'schedule_mode' AS trip,to_jsonb(s) AS selection,to_jsonb(p) AS place,to_jsonb(d) AS city,to_jsonb(parent) AS province FROM trips t JOIN trip_selections s ON s.trip_id=t.id JOIN places p ON p.id=s.place_id AND p.city_id=s.city_id JOIN destinations d ON d.id=t.city_id JOIN destinations parent ON parent.id=d.parent_id WHERE t.id=$1`,
          [trip.id],
        )
      ).rows;
    const before = await snapshot();
    assert.equal(before.length, 1);
    await runner(options);
    assert.deepEqual(await snapshot(), before);
    assert.equal(
      (await client.query('SELECT schedule_mode FROM trips WHERE id=$1', [trip.id])).rows[0]
        .schedule_mode,
      'auto',
    );
    await seedB(client);
    assert.deepEqual(await snapshot(), before);
    assert.equal(
      (await client.query("SELECT city_id FROM destination_admin_codes WHERE adcode='330106'"))
        .rows[0].city_id,
      city,
    );
    await assert.rejects(
      client.query(
        "INSERT INTO destinations (id,name,level,adcode) VALUES (gen_random_uuid(),'Duplicate','province','330000')",
      ),
      { code: '23505' },
    );
  } finally {
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await client.end();
  }
});

test('catalog ownership conflicts abort seeds and migrations without partial writes', async (t) => {
  const client = new Client({ connectionString: testDatabaseUrl(process.env.TEST_DATABASE_URL) });
  const schema = `hz_conflict_${randomUUID().replaceAll('-', '')}`;
  const dir = resolve(__dirname, '../../migrations');
  const migration = '202611290002_national_destinations';
  const prior = readdirSync(dir).filter((name) => name.endsWith('.js') && name < migration).length;
  await client.connect();
  try {
    await client.query(`CREATE SCHEMA "${schema}"`);
    const options = {
      dbClient: client,
      dir,
      schema,
      migrationsTable: 'pgmigrations',
      singleTransaction: true,
      migrationsSchema: schema,
      direction: 'up',
      log: () => {},
    };
    await runner({ ...options, count: prior });
    await client.query(`SET search_path TO "${schema}", public`);
    await seedB(client);
    const city = fixture.destinations[1].id;
    const other = (await client.query("SELECT id FROM destinations WHERE adcode='110100'")).rows[0]
      .id;
    // The seed normally refreshes the first fixture before reaching a later conflict.
    await client.query("UPDATE places SET name='Historical fixture' WHERE id=$1", [
      fixture.places[0].id,
    ]);
    async function snapshot() {
      const state = {};
      for (const table of ['destinations', 'destination_admin_codes', 'places', 'pgmigrations']) {
        state[table] = (await client.query(`SELECT * FROM ${table} ORDER BY 1`)).rows;
      }
      return state;
    }
    const occupied = fixture.places[1].id;
    await t.test('place ID belongs to another city', async () => {
      await client.query('UPDATE places SET city_id=$1 WHERE id=$2', [other, occupied]);
      const before = await snapshot();
      await assert.rejects(seedB(client), {
        message: `Place ${occupied} belongs to city ${other}, expected ${city}`,
      });
      assert.deepEqual(await snapshot(), before);
    });
    await client.query('UPDATE places SET city_id=$1 WHERE id=$2', [city, occupied]);
    await client.query("UPDATE destination_admin_codes SET city_id=$1 WHERE adcode='330110'", [
      other,
    ]);
    const districtError = { message: `District 330110 belongs to city ${other}, expected ${city}` };
    await t.test('seed rejects an existing district mapped to another city', async () => {
      const before = await snapshot();
      await assert.rejects(seedB(client), districtError);
      assert.deepEqual(await snapshot(), before);
    });
    await t.test(
      'national migration rolls back new destinations, mappings and migration history',
      async () => {
        const before = await snapshot();
        await assert.rejects(runner(options), districtError);
        assert.deepEqual(await snapshot(), before);
      },
    );
  } finally {
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await client.end();
  }
});
