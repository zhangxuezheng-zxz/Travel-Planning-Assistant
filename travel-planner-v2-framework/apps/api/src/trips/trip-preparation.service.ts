import { Injectable } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import type {
  Trip,
  VerifiedTripPlan,
  PlanningInput,
  RecommendationPlace,
} from '@travel/shared' with { 'resolution-mode': 'import' };
import { DatabaseService } from '../database/database.service';
import { ApiError } from '../common/api-error';
import { TripRepository } from './trip.repository';
import { TripCatalog } from './trip-catalog';
import { TripLogisticsService } from './trip-logistics.service';
import type { TripPlanOptions } from './trip-plan-options';
import { validateSchedule } from '../recommendations/rule-planner';
import { assertActivitiesFit } from './trip-activity-validation';

function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object')
    return (
      '{' +
      Object.keys(value)
        .sort()
        .map(
          (key) => JSON.stringify(key) + ':' + canonical((value as Record<string, unknown>)[key]),
        )
        .join(',') +
      '}'
    );
  return JSON.stringify(value) ?? 'null';
}
export function preparationFingerprint(
  trip: Trip,
  places: RecommendationPlace[],
  context: unknown,
) {
  const selected = new Set(trip.planningInput.selectedPlaceIds);
  const catalog = places
    .filter((p) => selected.has(p.id))
    .map((p) => ({ id: p.id, coordinates: p.coordinates, duration: p.suggestedDurationMinutes }))
    .sort((a, b) => a.id.localeCompare(b.id));
  return createHash('sha256')
    .update(
      canonical({
        version: 'verified-planner-v3',
        id: trip.id,
        ownerId: trip.ownerId,
        revision: trip.revision,
        planningInput: trip.planningInput,
        activities: trip.activities ?? [],
        catalog,
        context,
      }),
    )
    .digest('hex');
}
interface StoredPlan {
  id: string;
  trip_id: string;
  owner_id: string;
  fingerprint: string;
  plan: Trip;
  prepared_at: Date;
  expires_at: Date;
}
@Injectable()
export class TripPreparationService {
  constructor(
    private readonly repository: TripRepository,
    private readonly catalog: TripCatalog,
    private readonly logistics: TripLogisticsService,
    private readonly db: DatabaseService,
  ) {}
  private receipt(row: StoredPlan): VerifiedTripPlan {
    return {
      id: row.id,
      tripId: row.trip_id,
      revision: row.plan.revision,
      preparedAt: row.prepared_at.toISOString(),
      validUntil: row.expires_at.toISOString(),
      placeIds: [...row.plan.planningInput.selectedPlaceIds],
    };
  }
  private async snapshot(trip: Trip) {
    const [places, context] = await Promise.all([
      this.catalog.getCityPlaces(trip.planningInput.cityId),
      this.logistics.constraints(trip),
    ]);
    return { places, context, fingerprint: preparationFingerprint(trip, places, context) };
  }
  async prepare(
    ownerId: string,
    id: string,
    expectedRevision: number,
    placeIds?: string[],
    options: TripPlanOptions = {},
  ): Promise<VerifiedTripPlan> {
    const trip = await this.repository.get(ownerId, id);
    if (trip.revision !== expectedRevision)
      throw new ApiError('REVISION_CONFLICT', '行程已更新，请重新读取后核实', 409);
    if (trip.status !== 'planned') throw new ApiError('INVALID_SCHEDULE', '请先完成行程创建', 422);
    if (placeIds) await this.catalog.assertPlacesBelongToCity(trip.planningInput.cityId, placeIds);
    const requested = {
      ...trip,
      planningInput: {
        ...trip.planningInput,
        selectedPlaceIds: [...(placeIds ?? trip.planningInput.selectedPlaceIds)],
      },
    };
    const snapshot = await this.snapshot(requested);
    if (
      snapshot.places.some(
        (p) => requested.planningInput.selectedPlaceIds.includes(p.id) && !p.coordinates,
      )
    )
      throw new ApiError('LOCATION_REQUIRED', '部分景点尚未定位，无法完成高德核实', 422);
    const cached = await this.db.query<StoredPlan>(
      `SELECT * FROM trip_verified_plans WHERE owner_id=$1 AND trip_id=$2 AND fingerprint=$3
      AND expires_at > now() + interval '1 second' ORDER BY prepared_at DESC LIMIT 1`,
      [ownerId, id, snapshot.fingerprint],
    );
    if (cached.rows[0] && !options.refine) return this.receipt(cached.rows[0]);
    let validUntil = Date.now() + 300000;
    const opts: TripPlanOptions = {
      ...options,
      requireVerified: true,
      context: snapshot.context,
      onRouteValidity: (value) => {
        validUntil = Math.min(validUntil, value);
        options.onRouteValidity?.(value);
      },
    };
    const next = await this.logistics.replan(requested, snapshot.places, opts);
    options.signal?.throwIfAborted();
    validateSchedule(next.planningInput as PlanningInput, snapshot.places, next.days);
    assertActivitiesFit(next);
    await this.logistics.assertFits(next, snapshot.places, opts);
    const latest = await this.repository.get(ownerId, id);
    const check = await this.snapshot({
      ...latest,
      planningInput: {
        ...latest.planningInput,
        selectedPlaceIds: requested.planningInput.selectedPlaceIds,
      },
    });
    if (check.fingerprint !== snapshot.fingerprint)
      throw new ApiError('PREPARATION_STALE', '酒店、景点或交通条件已改变，请按最新条件核实', 409);
    options.signal?.throwIfAborted();
    if (!Number.isFinite(validUntil) || validUntil <= Date.now() + 1000)
      throw new ApiError('PREPARATION_EXPIRED', '部分高德路线刚刚过期，请重新核实', 410);
    const preparedAt = new Date();
    const result = await this.db.query<StoredPlan>(
      `INSERT INTO trip_verified_plans(id,trip_id,owner_id,fingerprint,plan,prepared_at,expires_at)
      VALUES($1,$2,$3,$4,$5::jsonb,$6,$7) RETURNING *`,
      [
        randomUUID(),
        id,
        ownerId,
        snapshot.fingerprint,
        JSON.stringify(next),
        preparedAt,
        new Date(validUntil),
      ],
    );
    await this.db.query('DELETE FROM trip_verified_plans WHERE expires_at <= now()');
    return this.receipt(result.rows[0]);
  }
  async read(ownerId: string, id: string, planId: string) {
    const result = await this.db.query<StoredPlan>(
      'SELECT * FROM trip_verified_plans WHERE id=$1 AND trip_id=$2 AND owner_id=$3',
      [planId, id, ownerId],
    );
    const row = result.rows[0];
    if (!row) throw new ApiError('NOT_FOUND', '已核实方案不存在，请重新核实', 404);
    if (row.expires_at.getTime() <= Date.now() + 1000)
      throw new ApiError('PREPARATION_EXPIRED', '高德核实结果已过期，请重新核实', 410);
    return row;
  }
  async apply(
    ownerId: string,
    id: string,
    planId: string,
    expectedRevision: number,
    options: TripPlanOptions = {},
  ) {
    const prepared = await this.read(ownerId, id, planId);
    return this.repository.mutate(ownerId, id, expectedRevision, async (current) => {
      const requested = {
        ...current,
        planningInput: {
          ...current.planningInput,
          selectedPlaceIds: [...prepared.plan.planningInput.selectedPlaceIds],
        },
      };
      const snapshot = await this.snapshot(requested);
      if (prepared.expires_at.getTime() <= Date.now() + 1000)
        throw new ApiError('PREPARATION_EXPIRED', '高德核实结果已过期，请重新核实', 410);
      if (snapshot.fingerprint !== prepared.fingerprint)
        throw new ApiError(
          'PREPARATION_STALE',
          '当前酒店、景点、活动或交通已改变，旧方案不能应用，请重新核实',
          409,
        );
      options.signal?.throwIfAborted();
      validateSchedule(
        requested.planningInput as PlanningInput,
        snapshot.places,
        prepared.plan.days,
      );
      assertActivitiesFit({ ...requested, days: prepared.plan.days });
      options.onCommitting?.();
      return { ...requested, days: structuredClone(prepared.plan.days) };
    });
  }
}
