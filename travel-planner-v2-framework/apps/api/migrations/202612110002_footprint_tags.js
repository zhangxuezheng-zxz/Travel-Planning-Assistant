exports.up = (pgm) => {
  pgm.addColumn('footprint_entries', {
    tags: { type: 'text[]', notNull: true, default: pgm.func("'{}'::text[]") },
  });
  pgm.createIndex('footprint_entries', 'tags', { method: 'gin' });
};

exports.down = (pgm) => {
  pgm.dropIndex('footprint_entries', 'tags');
  pgm.dropColumn('footprint_entries', 'tags');
};
