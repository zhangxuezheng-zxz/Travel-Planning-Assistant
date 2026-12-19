// 预算是行程自己的元数据，不改变推荐引擎的输入或账号偏好。
const rebuildView = `
    CREATE VIEW trip_resources AS SELECT t.*,
      COALESCE((SELECT jsonb_agg(s.place_id ORDER BY s.position) FROM trip_selections s WHERE s.trip_id=t.id),'[]'::jsonb) AS selected_place_ids,
      COALESCE((SELECT jsonb_agg(jsonb_build_object('date',d.date::text,'items',
        COALESCE((SELECT jsonb_agg(jsonb_build_object('placeId',i.place_id,'position',i.position,'startTime',i.start_time,
          'durationMinutes',i.duration_minutes,'travelMinutesFromPrevious',i.travel_minutes_from_previous,
          'travelTimeSource',i.travel_time_source,'reason',i.reason) ORDER BY i.position)
          FROM trip_items i WHERE i.trip_id=d.trip_id AND i.date=d.date),'[]'::jsonb)) ORDER BY d.date)
        FROM trip_days d WHERE d.trip_id=t.id),'[]'::jsonb) AS days FROM trips t;
`;
exports.up = (pgm) => {
  pgm.addColumn('trips', {
    daily_budget: { type: 'integer', check: 'daily_budget BETWEEN 1 AND 100000' },
  });
  pgm.sql('DROP VIEW trip_resources');
  pgm.sql(rebuildView);
};
exports.down = (pgm) => {
  pgm.sql('DROP VIEW trip_resources');
  pgm.dropColumn('trips', 'daily_budget');
  pgm.sql(rebuildView);
};
