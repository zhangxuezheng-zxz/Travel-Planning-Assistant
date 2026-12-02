/**
 * 行程 ↔ 足迹的关联表。
 *
 * 目的：让「行程完成后一键关联足迹」可以幂等执行，并区分三种情况：
 * - 已关联：同一行程同一站点已经有关联记录，直接跳过；
 * - 重复关联：同地点同日期已经有足迹（例如手动记录过），只补关联、不再新建；
 * - 行程被删除：trips 级联删掉关联记录，footprint_entries 及其媒体、手账全部保留。
 *
 * stop_id 不指向 trip_activities：活动在每次行程保存时会被整体删除重建，
 * 外键会连带删掉关联记录；这里只保存活动 id，由服务层在同步时清理失效站点。
 */
exports.up = (pgm) => {
  pgm.createTable('trip_footprint_links', {
    id: { type: 'uuid', primaryKey: true },
    owner_id: {
      type: 'uuid',
      notNull: true,
      references: 'users(id)',
      onDelete: 'CASCADE',
    },
    trip_id: {
      type: 'uuid',
      notNull: true,
      references: 'trips(id)',
      onDelete: 'CASCADE',
    },
    footprint_id: {
      type: 'uuid',
      notNull: true,
      references: 'footprint_entries(id)',
      onDelete: 'CASCADE',
    },
    day_date: { type: 'date', notNull: true },
    stop_kind: { type: 'varchar(10)', notNull: true },
    stop_id: { type: 'uuid', notNull: true },
    /** 足迹由关联流程新建时为 true；认领用户已有足迹时为 false。 */
    auto_created: { type: 'boolean', notNull: true, default: true },
    created_at: { type: 'timestamptz', notNull: true, default: pgm.func('current_timestamp') },
  });
  pgm.addConstraint('trip_footprint_links', 'trip_footprint_links_stop_kind_check', {
    check: "stop_kind IN ('place', 'activity')",
  });
  pgm.addConstraint('trip_footprint_links', 'trip_footprint_links_stop_unique', {
    unique: ['trip_id', 'stop_kind', 'stop_id'],
  });
  pgm.createIndex('trip_footprint_links', ['owner_id', 'trip_id']);
  pgm.createIndex('trip_footprint_links', 'footprint_id');
};

exports.down = (pgm) => {
  pgm.dropTable('trip_footprint_links');
};
