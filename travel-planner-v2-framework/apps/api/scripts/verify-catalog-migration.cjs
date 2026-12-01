const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { readdirSync } = require('node:fs');
const { resolve } = require('node:path');
const { Pool } = require('pg');
const { runner } = require('node-pg-migrate');
const catalog = require('@travel/shared/beijing-catalog.json');
const { generatePlan } = require('@travel/shared/recommendation-engine');
require('dotenv').config({ path: resolve(__dirname, '../../../.env'), quiet: true });

const migrationsDir = resolve(__dirname, '../migrations');
const migrationNames = readdirSync(migrationsDir)
  .filter((file) => file.endsWith('.js'))
  .sort()
  .map((file) => file.slice(0, -3));
const catalogMigration = '202611060004_c_place_catalog_and_trip_relations';
const retireMigration = '202611060005_retire_c_catalog';
const catalogIndex = migrationNames.indexOf(catalogMigration);
const retireIndex = migrationNames.indexOf(retireMigration);
// 目录迁移之前要先建好 destinations；之后的迁移数按文件名计算，避免插入新迁移后固定条数失效。
const initialCount = 3;
if (catalogIndex < initialCount || retireIndex <= catalogIndex) {
  throw new Error('迁移顺序与目录/退役迁移的预期不符');
}
// 只在本次创建的独立临时库验证；不会对项目库执行 down 或清空操作。
async function verify() {
  const source = new URL(process.env.DATABASE_URL);
  const name = `travel_migration_${randomBytes(8).toString('hex')}`;
  if (!/^travel_migration_[0-9a-f]{16}$/.test(name)) throw new Error('Unexpected database name');
  const admin = new Pool({ connectionString: source.toString() });
  const target = new URL(source);
  target.pathname = '/' + name;
  const testDb = new Pool({ connectionString: target.toString() });
  let created = false;
  const options = {
    databaseUrl: target.toString(),
    dir: migrationsDir,
    migrationsTable: 'pgmigrations',
    direction: 'up',
    logger: { info() {}, warn() {}, error() {} },
  };
  try {
    await admin.query(`CREATE DATABASE "${name}"`);
    created = true;
    await runner({ ...options, count: initialCount });
    const bDestinationId = randomUUID();
    await testDb.query(
      "INSERT INTO destinations(id, name, level, adcode) VALUES ($1, 'B upgrade fixture', 'province', '990000')",
      [bDestinationId],
    );
    await runner({ ...options, count: catalogIndex + 1 - initialCount });
    assert.equal(
      (await testDb.query('SELECT id FROM destinations WHERE adcode = $1', ['990000'])).rows[0].id,
      bDestinationId,
    );
    assert.equal((await testDb.query('SELECT count(*) FROM c_places')).rows[0].count, '18');
    console.log('PASS: 空临时库执行到 C 目录迁移，导入 18 个景点');
    await runner({ ...options, direction: 'down', count: 1 });
    const owner = randomUUID(),
      id = randomUUID();
    const input = {
      cityId: catalog.city.id,
      startDate: '2026-11-10',
      endDate: '2026-11-12',
      themes: ['history'],
      pace: 'standard',
      transportMode: 'transit',
      selectedPlaceIds: catalog.places.slice(0, 2).map((p) => p.id),
    };
    const plan = generatePlan(catalog.places, input);
    await testDb.query('INSERT INTO users(id,email) VALUES($1,$2)', [
      owner,
      'migration@example.invalid',
    ]);
    await testDb.query(
      `INSERT INTO trips(id,owner_id,title,city_id,start_date,end_date,revision,status,themes,pace,transport_mode,selected_place_ids,days)
      VALUES($1,$2,$3,$4,$5,$6,7,'planned',$7::jsonb,$8,$9,$10::jsonb,$11::jsonb)`,
      [
        id,
        owner,
        '迁移前已保存行程',
        input.cityId,
        input.startDate,
        input.endDate,
        JSON.stringify(input.themes),
        input.pace,
        input.transportMode,
        JSON.stringify(input.selectedPlaceIds),
        JSON.stringify(plan.days),
      ],
    );
    await runner({ ...options, count: 1 });
    let read = await testDb.query(
      'SELECT title,revision,selected_place_ids,days FROM trip_resources WHERE id=$1',
      [id],
    );
    assert.equal(read.rows[0].title, '迁移前已保存行程');
    assert.equal(read.rows[0].revision, 7);
    assert.deepEqual(read.rows[0].selected_place_ids, input.selectedPlaceIds);
    assert.deepEqual(read.rows[0].days, plan.days);
    console.log('PASS: 旧库已有名称、版本、选择和正式安排无损迁移到独立表');
    await runner({ ...options, direction: 'down', count: 1 });
    read = await testDb.query('SELECT selected_place_ids,days FROM trips WHERE id=$1', [id]);
    assert.deepEqual(read.rows[0].days, plan.days);
    await runner({ ...options, count: 1 });
    assert.deepEqual(
      (await testDb.query('SELECT days FROM trip_resources WHERE id=$1', [id])).rows[0].days,
      plan.days,
    );
    console.log('PASS: 新迁移回滚与再次升级均保持安排一致');
    // places 统一到 B：继续执行到退役迁移，删除 C 的旧目录表与相关外键。
    await runner({ ...options, count: retireIndex - catalogIndex });
    for (const table of ['c_places', 'c_destinations']) {
      assert.equal(
        (await testDb.query('SELECT to_regclass($1) AS relation', [`public.${table}`])).rows[0]
          .relation,
        null,
        `${table} 应已删除`,
      );
    }
    console.log('PASS: places 统一到 B 后，C 的旧目录表已删除');
    // 升级已有账号时不强制重新引导，升级后新建账号才需要首次偏好设置。
    await runner({ ...options, count: Infinity });
    const expanded = require('../migrations/data/catalog-20261201.json');
    const { seedBeijing } = require('./seed-beijing.cjs');
    const destinationSnapshot = (
      await testDb.query('SELECT id,adcode,parent_id FROM destinations ORDER BY adcode')
    ).rows;
    await seedBeijing(testDb);
    await seedBeijing(testDb);
    assert.deepEqual(
      (await testDb.query('SELECT id,adcode,parent_id FROM destinations ORDER BY adcode')).rows,
      destinationSnapshot,
    );
    const imported = (
      await testDb.query(
        `SELECT p.id,p.name,d.adcode FROM places p JOIN destinations d ON d.id=p.city_id
       WHERE p.id=ANY($1::uuid[]) ORDER BY p.id`,
        [expanded.places.map((p) => p.id)],
      )
    ).rows;
    assert.deepEqual(
      imported,
      expanded.places
        .map((p) => ({ id: p.id, name: p.name, adcode: p.cityAdcode }))
        .sort((a, b) => a.id.localeCompare(b.id)),
    );
    assert.deepEqual(
      (await testDb.query('SELECT selected_place_ids,days FROM trip_resources WHERE id=$1', [id]))
        .rows[0],
      { selected_place_ids: input.selectedPlaceIds, days: plan.days },
    );
    console.log('PASS: 多城市迁移与重复导入保留既有城市ID、景点归属及历史行程');
    assert.ok(
      (await testDb.query('SELECT onboarding_completed_at FROM users WHERE id=$1', [owner])).rows[0]
        .onboarding_completed_at,
    );
    const newcomer = randomUUID();
    await testDb.query('INSERT INTO users(id,email) VALUES($1,$2)', [
      newcomer,
      'onboarding-migration@example.invalid',
    ]);
    assert.equal(
      (await testDb.query('SELECT onboarding_completed_at FROM users WHERE id=$1', [newcomer]))
        .rows[0].onboarding_completed_at,
      null,
    );
    console.log('PASS: 旧账号无需首次引导，新账号保留待设置状态');
  } finally {
    await testDb.end();
    if (created) await admin.query(`DROP DATABASE "${name}"`);
    await admin.end();
  }
}
verify().catch((error) => {
  console.error(`Migration verification failed: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
});
