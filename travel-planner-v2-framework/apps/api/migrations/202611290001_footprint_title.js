exports.up = (pgm) => pgm.addColumn('footprint_entries', { title: { type: 'varchar(120)' } });
exports.down = (pgm) => pgm.dropColumn('footprint_entries', 'title');
