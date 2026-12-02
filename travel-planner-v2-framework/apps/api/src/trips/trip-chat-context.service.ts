import { Injectable } from '@nestjs/common';
import type { TripChatContextPage, TripChatPlace } from '@travel/shared' with {
  'resolution-mode': 'import',
};
import { PlacesRepository } from '../places/places.repository';
import { TripRepository } from './trip.repository';
import { DatabaseService } from '../database/database.service';
import { readStays } from './trip-stays.data';

@Injectable()
export class TripChatContextService {
  constructor(
    private readonly trips: TripRepository,
    private readonly places: PlacesRepository,
    private readonly db: DatabaseService,
  ) {}

  async list(ownerId: string, page: number, pageSize: number): Promise<TripChatContextPage> {
    // 必须先按已验证的用户筛选行程，再读取这些行程引用的公开地点资料。
    const result = await this.trips.list(ownerId, page, pageSize);
    if (!result.items.length) return { ...result, items: [] };
    const cityIds = [...new Set(result.items.map((trip) => trip.planningInput.cityId))];
    const placeIds = [
      ...new Set(
        result.items.flatMap((trip) => [
          ...trip.planningInput.selectedPlaceIds,
          ...trip.days.flatMap((day) => day.items.map((item) => item.placeId)),
        ]),
      ),
    ];
    const [cities, places, states] = await Promise.all([
      this.places.getCities(cityIds),
      placeIds.length ? this.places.getPlaces(placeIds) : Promise.resolve([]),
      this.db.query<{ trip_id: string; state: unknown }>(
        'SELECT trip_id,state FROM trip_state WHERE owner_id=$1 AND trip_id=ANY($2::uuid[])',
        [ownerId, result.items.map((trip) => trip.id)],
      ),
    ]);
    const staysByTrip = new Map(
      states.rows.map((row) => [row.trip_id, readStays(row.state).items]),
    );
    const cityById = new Map(cities.map((city) => [city.id, city]));
    const placeById = new Map(places.map((place) => [place.id, place]));
    return {
      page: result.page,
      pageSize: result.pageSize,
      total: result.total,
      items: result.items.map((trip) => {
        const input = trip.planningInput;
        const city = cityById.get(input.cityId);
        const stays = staysByTrip.get(trip.id) ?? [];
        const describe = (id: string): TripChatPlace => {
          const place = placeById.get(id);
          const available = place !== undefined && place.cityId === input.cityId;
          return {
            id,
            name: available ? place.name : null,
            address: available ? place.address : null,
            available,
          };
        };
        return {
          id: trip.id,
          title: trip.title,
          status: trip.status,
          revision: trip.revision,
          city: { id: input.cityId, name: city?.name ?? null },
          timeZone: city?.timeZone ?? 'Asia/Shanghai',
          startDate: input.startDate,
          endDate: input.endDate,
          themes: input.themes,
          pace: input.pace,
          transportMode: input.transportMode,
          selectedPlaces: input.selectedPlaceIds.map(describe),
          days: trip.days.map((day) => ({
            date: day.date,
            stays: stays.filter(
              (stay) =>
                stay.checkInDate &&
                stay.checkOutDate &&
                stay.checkInDate <= day.date &&
                day.date < stay.checkOutDate,
            ),
            items: [...day.items]
              .sort((a, b) => a.position - b.position)
              .map((item) => ({ ...item, place: describe(item.placeId) })),
          })),
          activities: trip.activities ?? [],
          stays,
          updatedAt: trip.updatedAt,
        };
      }),
    };
  }
}
