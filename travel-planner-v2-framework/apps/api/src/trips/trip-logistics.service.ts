import { Injectable } from '@nestjs/common';
import type { RecommendationPlace, Trip } from '@travel/shared' with {
  'resolution-mode': 'import',
};
import { logisticsDetails, planWithLogistics } from '@travel/shared/trip-logistics';
import { DatabaseService } from '../database/database.service';
import { TransportTicketsService } from './transport-tickets.service';
import { readStays } from './trip-stays.data';
import { ApiError } from '../common/api-error';

@Injectable()
export class TripLogisticsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly tickets: TransportTicketsService,
  ) {}
  private async inputs(trip: Trip) {
    const tickets = await this.tickets.list(trip.ownerId, trip.id);
    const state = await this.db.query<{ state: unknown }>(
      'SELECT state FROM trip_state WHERE trip_id=$1 AND owner_id=$2',
      [trip.id, trip.ownerId],
    );
    return { tickets: tickets.items, stays: readStays(state.rows[0]?.state).items };
  }
  async details(trip: Trip, places: RecommendationPlace[]) {
    const { tickets, stays } = await this.inputs(trip);
    return logisticsDetails(trip, places, tickets, stays);
  }
  async replan(trip: Trip, places: RecommendationPlace[]) {
    const { tickets, stays } = await this.inputs(trip);
    const plan = planWithLogistics(trip, places, tickets, stays);
    if (plan.unassignedPlaceIds.length)
      throw new ApiError(
        'LOGISTICS_CONFLICT',
        '按酒店、交通票和现有活动时间无法安排全部景点，请减少景点、延长日期或调整交通票',
        422,
        { placeIds: plan.unassignedPlaceIds },
      );
    return { ...trip, days: plan.days };
  }
  async assertFits(trip: Trip, places: RecommendationPlace[]) {
    const details = await this.details(trip, places);
    const conflicts = details.days.flatMap((d) =>
      d.conflicts.map((message) => ({ date: d.date, message })),
    );
    if (conflicts.length)
      throw new ApiError('LOGISTICS_CONFLICT', conflicts[0].message, 422, { conflicts });
  }
}
