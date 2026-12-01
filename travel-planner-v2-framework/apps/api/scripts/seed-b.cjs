const { resolve } = require('node:path');
const { Client } = require('pg');
const { config } = require('dotenv');
const fixture = require('../../../docs/examples/demo-scenario.json');

class CatalogConflict extends Error {}

async function seedB(client) {
  await client.query('BEGIN');
  try {
    const destinationIds = new Map();
    for (const d of fixture.destinations) {
      const parentId = d.parentId ? destinationIds.get(d.parentId) : null;
      await client.query(
        `INSERT INTO destinations (id,name,level,parent_id,adcode,time_zone)
         VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (adcode) DO NOTHING`,
        [d.id, d.name, d.level, parentId, d.adcode, d.timeZone],
      );
      const {
        rows: [saved],
      } = await client.query(
        'SELECT id,level,parent_id FROM destinations WHERE adcode=$1 FOR NO KEY UPDATE',
        [d.adcode],
      );
      if (!saved || saved.level !== d.level || saved.parent_id !== parentId)
        throw new CatalogConflict(`Destination hierarchy conflict for ${d.adcode}`);
      destinationIds.set(d.id, saved.id);
    }
    for (const p of fixture.places) {
      const cityId = destinationIds.get(p.cityId);
      const result = await client.query(
        `INSERT INTO places
        (id,city_id,name,categories,address,longitude,latitude,coordinate_system,suggested_duration_minutes,description,opening_hours_text,source,updated_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
        ON CONFLICT (id) DO UPDATE SET name=excluded.name,categories=excluded.categories,
        address=excluded.address,longitude=excluded.longitude,latitude=excluded.latitude,
        suggested_duration_minutes=excluded.suggested_duration_minutes,description=excluded.description,
        opening_hours_text=excluded.opening_hours_text,updated_at=excluded.updated_at WHERE places.source='fixture' AND places.city_id=excluded.city_id`,
        [
          p.id,
          cityId,
          p.name,
          p.categories,
          p.address,
          p.coordinates.longitude,
          p.coordinates.latitude,
          p.coordinates.coordinateSystem,
          p.suggestedDurationMinutes,
          p.description,
          p.openingHoursText,
          p.source,
          p.updatedAt,
        ],
      );
      if (result.rowCount === 0) {
        // ON CONFLICT locked the existing place. Preserve curated data in the same city.
        const {
          rows: [saved],
        } = await client.query('SELECT city_id FROM places WHERE id=$1', [p.id]);
        if (saved.city_id !== cityId)
          throw new CatalogConflict(
            `Place ${p.id} belongs to city ${saved.city_id}, expected ${cityId}`,
          );
      }
    }
    const hangzhouId = destinationIds.get(fixture.destinations[1].id);
    await client.query(
      'UPDATE destinations SET amap_citycode=$1 WHERE id=$2 AND amap_citycode IS NULL',
      ['0571', hangzhouId],
    );
    // Explicit demo district mappings; unknown codes remain unconfirmed, never guessed by prefix.
    for (const adcode of ['330106', '330110']) {
      await client.query(
        `INSERT INTO destination_admin_codes (adcode,city_id) VALUES ($1,$2)
        ON CONFLICT (adcode) DO NOTHING`,
        [adcode, hangzhouId],
      );
      const {
        rows: [mapping],
      } = await client.query(
        'SELECT city_id FROM destination_admin_codes WHERE adcode=$1 FOR SHARE',
        [adcode],
      );
      if (mapping?.city_id !== hangzhouId)
        throw new CatalogConflict(
          `District ${adcode} belongs to city ${mapping?.city_id ?? 'unknown'}, expected ${hangzhouId}`,
        );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}
async function main() {
  config({ path: resolve(__dirname, '../../../.env') });
  if (process.env.NODE_ENV === 'production' || !process.argv.includes('--development'))
    throw new Error('Use --development in a development environment');
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  try {
    await client.connect();
    await seedB(client);
    console.log('B demo destinations and places seeded; no user accounts created.');
  } finally {
    await client.end();
  }
}
module.exports = { seedB };
if (require.main === module)
  main().catch((error) => {
    console.error(
      error instanceof CatalogConflict
        ? error.message
        : 'B seed failed. Check the database and migration state.',
    );
    process.exitCode = 1;
  });
