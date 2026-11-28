exports.up = (pgm) => {
  pgm.addColumn('footprint_entries', {
    catalog_place_id: { type: 'uuid', references: 'places(id)', onDelete: 'SET NULL' },
  });
};
exports.down = (pgm) => pgm.dropColumn('footprint_entries', 'catalog_place_id');
