// Frozen, audited catalog. Never load the mutable application JSON from a migration.
const catalog = require('./data/catalog-20261201.json');
const json = (value) => "'" + JSON.stringify(value).replaceAll("'", "''") + "'::jsonb";

exports.up = (pgm) => {
  pgm.sql(`
    LOCK TABLE destinations IN SHARE ROW EXCLUSIVE MODE;
    INSERT INTO destinations(id,name,level,parent_id,adcode,amap_citycode,time_zone)
    SELECT d.id,d.name,d.level,NULL,d.adcode,d."amapCitycode",d."timeZone"
    FROM jsonb_to_recordset(${json(catalog.destinations.filter((d) => d.level === 'province'))}) AS d(
      id uuid,name text,level text,adcode text,"amapCitycode" text,"timeZone" text)
    ON CONFLICT(adcode) DO NOTHING;

    INSERT INTO destinations(id,name,level,parent_id,adcode,amap_citycode,time_zone)
    SELECT d.id,d.name,d.level,parent.id,d.adcode,d."amapCitycode",d."timeZone"
    FROM jsonb_to_recordset(${json(catalog.destinations.filter((d) => d.level === 'city'))}) AS d(
      id uuid,name text,level text,"parentId" uuid,adcode text,"amapCitycode" text,"timeZone" text)
    JOIN jsonb_to_recordset(${json(catalog.destinations)}) AS ref(id uuid,adcode text) ON ref.id=d."parentId"
    JOIN destinations parent ON parent.adcode=ref.adcode AND parent.level='province'
    ON CONFLICT(adcode) DO NOTHING;

    DO $catalog_audit$
    DECLARE imported integer;
    BEGIN
      -- National destination migrations generate IDs. Resolve by adcode, preserving
      -- existing city IDs and every trip/footprint foreign key on an upgraded DB.
      IF EXISTS (
        SELECT 1 FROM jsonb_to_recordset(${json(catalog.destinations)}) AS ref(
          id uuid,level text,adcode text,"parentId" uuid)
        LEFT JOIN destinations actual ON actual.adcode=ref.adcode
        LEFT JOIN jsonb_to_recordset(${json(catalog.destinations)}) AS parent(id uuid,adcode text)
          ON parent.id=ref."parentId"
        LEFT JOIN destinations actual_parent ON actual_parent.adcode=parent.adcode
        WHERE actual.id IS NULL OR actual.level<>ref.level
          OR (ref.level='city' AND actual.parent_id IS DISTINCT FROM actual_parent.id)
      ) THEN RAISE EXCEPTION 'Catalog destination hierarchy conflict'; END IF;

      INSERT INTO places(id,city_id,name,categories,address,longitude,latitude,coordinate_system,
        suggested_duration_minutes,description,opening_hours_text,source)
      SELECT p.id,city.id,p.name,p.categories,p.address,p.longitude,p.latitude,'GCJ-02',
        p."suggestedDurationMinutes",p.description,p."openingHoursText",'curated'
      FROM jsonb_to_recordset(${json(catalog.places)}) AS p(
        id uuid,"cityAdcode" text,name text,categories text[],address text,
        longitude double precision,latitude double precision,"suggestedDurationMinutes" integer,
        description text,"openingHoursText" text)
      JOIN destinations city ON city.adcode=p."cityAdcode" AND city.level='city'
      ON CONFLICT(id) DO UPDATE SET
        categories=excluded.categories,address=excluded.address,longitude=excluded.longitude,
        latitude=excluded.latitude,coordinate_system=excluded.coordinate_system,
        suggested_duration_minutes=excluded.suggested_duration_minutes,
        description=excluded.description,opening_hours_text=excluded.opening_hours_text,updated_at=NOW()
      WHERE places.source='curated' AND places.city_id=excluded.city_id AND places.name=excluded.name;
      GET DIAGNOSTICS imported = ROW_COUNT;
      IF imported <> ${catalog.places.length} THEN
        RAISE EXCEPTION 'Catalog place identity conflict; no catalog changes committed';
      END IF;
    END $catalog_audit$;
  `);
};
// New catalog rows may already be referenced by trips. Correct with a new migration.
exports.down = false;
