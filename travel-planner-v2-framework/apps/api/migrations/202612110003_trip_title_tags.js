exports.up = (pgm) => {
  // 已有的一键关联也补上行程名标签；新关联在同步时写入。
  pgm.sql(`
    WITH desired AS (
      SELECT l.footprint_id, l.owner_id,
             array_agg(DISTINCT left(btrim(t.title), 20)) AS trip_tags
      FROM trip_footprint_links l
      JOIN trips t ON t.id = l.trip_id
      WHERE btrim(t.title) <> ''
      GROUP BY l.footprint_id, l.owner_id
    )
    UPDATE footprint_entries f
    SET tags = (
          SELECT ARRAY(
            SELECT DISTINCT tag FROM unnest(f.tags || desired.trip_tags) AS tag
            LIMIT 10
          )
        ),
        updated_at = CURRENT_TIMESTAMP
    FROM desired
    WHERE f.id = desired.footprint_id AND f.owner_id = desired.owner_id
  `);
};

exports.down = () => {
  // 标签是用户可编辑数据，回滚时不删除可能已被修改的行程标签。
};
