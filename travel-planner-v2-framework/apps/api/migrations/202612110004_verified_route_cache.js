exports.up = (pgm) => {
  pgm.createTable('amap_route_cache', {
    cache_key: { type: 'varchar(64)', primaryKey: true },
    route: { type: 'jsonb', notNull: true },
    queried_at: { type: 'timestamptz', notNull: true },
    expires_at: { type: 'timestamptz', notNull: true },
  });
  pgm.addConstraint('amap_route_cache', 'amap_route_cache_validity', {
    check:
      "expires_at > queried_at AND expires_at <= queried_at + interval '5 minutes' AND route->>'source' = 'provider'",
  });
  pgm.createIndex('amap_route_cache', 'expires_at');
  pgm.createTable('trip_verified_plans', {
    id: { type: 'uuid', primaryKey: true },
    trip_id: { type: 'uuid', notNull: true, references: 'trips(id)', onDelete: 'CASCADE' },
    owner_id: { type: 'uuid', notNull: true, references: 'users(id)', onDelete: 'CASCADE' },
    fingerprint: { type: 'varchar(64)', notNull: true },
    plan: { type: 'jsonb', notNull: true },
    prepared_at: { type: 'timestamptz', notNull: true },
    expires_at: { type: 'timestamptz', notNull: true },
  });
  pgm.createIndex('trip_verified_plans', ['trip_id', 'owner_id', 'fingerprint', 'expires_at']);
  pgm.createIndex('trip_verified_plans', 'expires_at');
};
exports.down = (pgm) => {
  pgm.dropTable('trip_verified_plans');
  pgm.dropTable('amap_route_cache');
};
