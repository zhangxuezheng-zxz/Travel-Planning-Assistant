import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { DatabaseService } from '../../database/database.service';
import type { RoutePreview } from '../../b/types';

@Injectable()
export class AmapRouteCacheStore {
  private lastSweep = 0;
  constructor(private readonly db: DatabaseService) {}
  private hash(key: string) {
    return createHash('sha256')
      .update('amap-v5-fastest-v1:' + key)
      .digest('hex');
  }
  async get(key: string): Promise<RoutePreview | undefined> {
    const result = await this.db.query<{ route: RoutePreview; queried_at: Date; expires_at: Date }>(
      'SELECT route,queried_at,expires_at FROM amap_route_cache WHERE cache_key=$1 AND expires_at > now()',
      [this.hash(key)],
    );
    const row = result.rows[0];
    if (
      !row ||
      row.route.source !== 'provider' ||
      !Number.isSafeInteger(row.route.durationMinutes) ||
      row.route.durationMinutes <= 0
    )
      return undefined;
    return {
      ...row.route,
      verifiedAt: row.queried_at.toISOString(),
      validUntil: row.expires_at.toISOString(),
    };
  }
  async put(key: string, route: RoutePreview) {
    if (route.source !== 'provider' || !route.verifiedAt || !route.validUntil) return;
    await this.db.query(
      `INSERT INTO amap_route_cache(cache_key,route,queried_at,expires_at) VALUES($1,$2::jsonb,$3,$4)
      ON CONFLICT(cache_key) DO UPDATE SET route=EXCLUDED.route,queried_at=EXCLUDED.queried_at,expires_at=EXCLUDED.expires_at
      WHERE amap_route_cache.queried_at <= EXCLUDED.queried_at`,
      [this.hash(key), JSON.stringify(route), route.verifiedAt, route.validUntil],
    );
    if (Date.now() - this.lastSweep > 60000) {
      this.lastSweep = Date.now();
      await this.db.query('DELETE FROM amap_route_cache WHERE expires_at <= now()');
    }
  }
}
