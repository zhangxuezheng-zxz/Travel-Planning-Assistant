// Mainland divisions from modood/Administrative-divisions-of-China (pca-code).
const provinces = require('./data/china-destinations.json');
exports.up = (pgm) => {
  const data = JSON.stringify(provinces).replaceAll("'", "''");
  // Fresh installs retain the published Hangzhou demo IDs. Existing adcodes keep their own IDs.
  pgm.sql(`LOCK TABLE destinations, destination_admin_codes IN SHARE ROW EXCLUSIVE MODE;
    WITH p AS (SELECT value FROM jsonb_array_elements('${data}'::jsonb))
    INSERT INTO destinations(id,name,level,adcode)
    SELECT CASE WHEN value->>0 = '330000' THEN '20000000-0000-4000-8000-000000000001'::uuid ELSE gen_random_uuid() END, value->>1, 'province', value->>0 FROM p ON CONFLICT(adcode) DO NOTHING;
    WITH p AS (SELECT value FROM jsonb_array_elements('${data}'::jsonb))
    INSERT INTO destinations(id,name,level,parent_id,adcode)
    SELECT CASE WHEN c->>0 = '330100' THEN '20000000-0000-4000-8000-000000000002'::uuid ELSE gen_random_uuid() END, c->>1, 'city', d.id, c->>0 FROM p JOIN destinations d ON d.adcode=p.value->>0
    CROSS JOIN LATERAL jsonb_array_elements(p.value->2) c ON CONFLICT(adcode) DO NOTHING;
    WITH p AS (SELECT value FROM jsonb_array_elements('${data}'::jsonb))
    INSERT INTO destination_admin_codes(adcode,city_id)
    SELECT code, d.id FROM p CROSS JOIN LATERAL jsonb_array_elements(p.value->2) c
    JOIN destinations d ON d.adcode=c->>0 CROSS JOIN LATERAL jsonb_array_elements_text(c->2) code
    ON CONFLICT(adcode) DO NOTHING;
    DO $verify$
    DECLARE conflict record;
    BEGIN
      SELECT code, mapping.city_id AS actual, city.id AS expected INTO conflict
      FROM jsonb_array_elements('${data}'::jsonb) province
      CROSS JOIN LATERAL jsonb_array_elements(province->2) locality
      CROSS JOIN LATERAL jsonb_array_elements_text(locality->2) code
      JOIN destinations city ON city.adcode=locality->>0
      JOIN destination_admin_codes mapping ON mapping.adcode=code
      WHERE mapping.city_id <> city.id
      ORDER BY code LIMIT 1;
      IF FOUND THEN
        RAISE EXCEPTION 'District % belongs to city %, expected %', conflict.code, conflict.actual, conflict.expected;
      END IF;
    END $verify$;`);
};
// Catalog rows may already be referenced by saved trips.
exports.down = false;
