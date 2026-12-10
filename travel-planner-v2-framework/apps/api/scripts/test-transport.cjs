const { resolve } = require('node:path');
const { spawnSync } = require('node:child_process');
const { runner } = require('node-pg-migrate');
require('dotenv').config({ path: resolve(__dirname, '../../../.env'), quiet: true });
async function main() {
  const url = process.env.TRIP_TEST_DATABASE_URL;
  if (!url || !new URL(url).pathname.endsWith('_test'))
    throw new Error('Set TRIP_TEST_DATABASE_URL to a dedicated database ending in _test');
  await runner({
    databaseUrl: url,
    dir: resolve(__dirname, '../migrations'),
    direction: 'up',
    migrationsTable: 'pgmigrations',
    log: () => {},
    logger: { info: () => {}, warn: () => {}, error: () => {} },
  });
  const result = spawnSync(
    process.execPath,
    ['--test', 'tests/integration/transport-logistics.test.cjs'],
    { cwd: resolve(__dirname, '..'), env: process.env, stdio: 'inherit' },
  );
  process.exitCode = result.status ?? 1;
}
main().catch(() => {
  console.error('交通票集成测试失败，请检查专用测试库配置。');
  process.exitCode = 1;
});
