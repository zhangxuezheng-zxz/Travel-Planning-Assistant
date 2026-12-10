exports.up = (pgm) => {
  pgm.createTable('transport_tickets', {
    id: { type: 'uuid', primaryKey: true },
    trip_id: { type: 'uuid', notNull: true, references: 'trips(id)', onDelete: 'CASCADE' },
    revision: { type: 'integer', notNull: true, default: 1 },
    type: { type: 'text', notNull: true },
    role: { type: 'text', notNull: true },
    number: { type: 'varchar(40)', notNull: true },
    departure_station: { type: 'varchar(120)', notNull: true },
    arrival_station: { type: 'varchar(120)', notNull: true },
    departure_at: { type: 'timestamptz', notNull: true },
    arrival_at: { type: 'timestamptz', notNull: true },
    buffer_minutes: { type: 'integer', notNull: true },
    reminder_enabled: { type: 'boolean', notNull: true, default: true },
    reminder_lead_minutes: { type: 'integer', notNull: true },
    reminder_completed: { type: 'boolean', notNull: true, default: false },
    completed: { type: 'boolean', notNull: true, default: false },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('NOW()') },
    updated_at: { type: 'timestamptz', notNull: true, default: pgm.func('NOW()') },
  });
  pgm.addConstraint('transport_tickets', 'transport_tickets_values', {
    check:
      "type IN ('train','flight') AND role IN ('arrival','departure','transfer') AND arrival_at > departure_at AND arrival_at <= departure_at + interval '7 days' AND buffer_minutes BETWEEN 0 AND 360 AND reminder_lead_minutes BETWEEN 0 AND 1440 AND revision > 0",
  });
  pgm.createIndex('transport_tickets', ['trip_id', 'departure_at']);
};
exports.down = (pgm) => {
  pgm.dropTable('transport_tickets');
};
