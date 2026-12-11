exports.up = (pgm) => {
  pgm.addColumn('trips', {
    schedule_mode: {
      type: 'varchar(10)',
      notNull: true,
      default: 'auto',
      check: "schedule_mode IN ('auto', 'free')",
    },
  });
  // trip_resources 在 202611060004 建立时固定了列；新增列后必须重建视图。
  // 不能用 CREATE OR REPLACE：t.* 的新列会改变中间列位置，Postgres 会拒绝。
  pgm.sql('DROP VIEW IF EXISTS trip_resources');
  pgm.sql(`
    CREATE VIEW trip_resources AS SELECT t.*,
      COALESCE((SELECT jsonb_agg(s.place_id ORDER BY s.position) FROM trip_selections s WHERE s.trip_id=t.id),'[]'::jsonb) AS selected_place_ids,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('date',d.date::text,'items',
        COALESCE((SELECT jsonb_agg(jsonb_build_object('placeId',i.place_id,'position',i.position,'startTime',i.start_time,
          'durationMinutes',i.duration_minutes,'travelMinutesFromPrevious',i.travel_minutes_from_previous,
          'travelTimeSource',i.travel_time_source,'reason',i.reason) ORDER BY i.position)
          FROM trip_items i WHERE i.trip_id=d.trip_id AND i.date=d.date),'[]'::jsonb)) ORDER BY d.date)
        FROM trip_days d WHERE d.trip_id=t.id),'[]'::jsonb) AS days FROM trips t;
  `);
};

exports.down = (pgm) => {
  pgm.sql('DROP VIEW IF EXISTS trip_resources');
  pgm.dropColumn('trips', 'schedule_mode');
  // 恢复 202611060004 的旧视图。
  pgm.sql(`
    CREATE VIEW trip_resources AS SELECT t.*,
      COALESCE((SELECT jsonb_agg(s.place_id ORDER BY s.position) FROM trip_selections s WHERE s.trip_id=t.id),'[]'::jsonb) AS selected_place_ids,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('date',d.date::text,'items',
        COALESCE((SELECT jsonb_agg(jsonb_build_object('placeId',i.place_id,'position',i.position,'startTime',i.start_time,
          'durationMinutes',i.duration_minutes,'travelMinutesFromPrevious',i.travel_minutes_from_previous,
          'travelTimeSource',i.travel_time_source,'reason',i.reason) ORDER BY i.position)
          FROM trip_items i WHERE i.trip_id=d.trip_id AND i.date=d.date),'[]'::jsonb)) ORDER BY d.date)
        FROM trip_days d WHERE d.trip_id=t.id),'[]'::jsonb) AS days FROM trips t;
  `);
};
