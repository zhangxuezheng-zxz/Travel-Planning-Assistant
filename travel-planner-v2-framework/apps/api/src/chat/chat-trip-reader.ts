import { Injectable } from '@nestjs/common';
import { TripsService } from '../trips/trips.service';
import { PlacesRepository } from '../places/places.repository';
import { DatabaseService } from '../database/database.service';
import { readStays } from '../trips/trip-stays.data';

@Injectable()
export class ChatTripReader {
  constructor(
    private readonly trips: TripsService,
    private readonly places: PlacesRepository,
    private readonly db: DatabaseService,
  ) {}

  async read(ownerId: string, tripId: string) {
    const trip = await this.trips.get(ownerId, tripId);
    const input = trip.planningInput;
    const ids = [
      ...new Set([
        ...input.selectedPlaceIds,
        ...trip.days.flatMap((day) => day.items.map((item) => item.placeId)),
      ]),
    ];
    const [city, places, state] = await Promise.all([
      this.places.getCity(input.cityId),
      this.places.getPlaces(ids),
      this.db.query<{ state: unknown }>(
        'SELECT state FROM trip_state WHERE trip_id=$1 AND owner_id=$2',
        [tripId, ownerId],
      ),
    ]);
    const stays = readStays(state.rows[0]?.state).items;
    const names = new Map(places.map((place) => [place.id, place.name]));
    const activities = trip.activities ?? [];
    return {
      cityName: city?.name,
      placeNames: [...new Set([...names.values(), ...activities.map((item) => item.placeName)])],
      itinerary: {
        title: trip.title,
        status: trip.status,
        startDate: input.startDate,
        endDate: input.endDate,
        destination: city?.name,
        transportMode: input.transportMode,
        stays,
        selectedPlaces: input.selectedPlaceIds.map((id) => names.get(id) ?? '名称缺失'),
        days: trip.days.map((day) => ({
          date: day.date,
          stays: stays.filter(
            (stay) =>
              stay.checkInDate &&
              stay.checkOutDate &&
              stay.checkInDate <= day.date &&
              day.date < stay.checkOutDate,
          ),
          stops: day.items.map((item) => ({
            name: names.get(item.placeId) ?? '名称缺失',
            startTime: item.startTime,
            durationMinutes: item.durationMinutes,
            travelMinutesFromPrevious: item.travelMinutesFromPrevious,
            travelTimeSource: item.travelTimeSource,
          })),
        })),
        activities: activities.map(
          ({ date, startTime, durationMinutes, title, placeName, address }) => ({
            date,
            startTime,
            durationMinutes,
            title,
            placeName,
            address,
          }),
        ),
      },
    };
  }
}
