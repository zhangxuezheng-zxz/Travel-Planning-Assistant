import { Injectable } from '@nestjs/common';
import { TripsService } from '../trips/trips.service';
import { PlacesRepository } from '../places/places.repository';

@Injectable()
export class ChatTripReader {
  constructor(
    private readonly trips: TripsService,
    private readonly places: PlacesRepository,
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
    const [city, places] = await Promise.all([
      this.places.getCity(input.cityId),
      this.places.getPlaces(ids),
    ]);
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
        selectedPlaces: input.selectedPlaceIds.map((id) => names.get(id) ?? '名称缺失'),
        days: trip.days.map((day) => ({
          date: day.date,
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
