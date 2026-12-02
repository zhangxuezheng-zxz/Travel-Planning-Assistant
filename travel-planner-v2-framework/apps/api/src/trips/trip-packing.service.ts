import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type {
  AddPackingItems,
  PackingList,
  PackingSuggestions,
  TripPackingItem,
} from '@travel/shared' with { 'resolution-mode': 'import' };
import { ApiError } from '../common/api-error';
import { DatabaseService } from '../database/database.service';
import { PlacesRepository } from '../places/places.repository';
import { TripRepository } from './trip.repository';
import { readStays } from './trip-stays.data';
import { normalize } from './trip-state.service';
import { PackingWeatherService } from './packing-weather.service';
import { buildPackingSuggestions } from './packing-rules';
import { readPackingReminder } from './packing-reminder';
import type { PackingReminder } from '@travel/shared' with { 'resolution-mode': 'import' };

@Injectable()
export class TripPackingService {
  constructor(
    private readonly trips: TripRepository,
    private readonly db: DatabaseService,
    private readonly places: PlacesRepository,
    private readonly weather: PackingWeatherService,
  ) {}
  async suggestions(owner: string, id: string): Promise<PackingSuggestions> {
    return (await this.context(owner, id)).suggestions;
  }
  private async context(owner: string, id: string) {
    const trip = await this.trips.get(owner, id);
    const ids = [
      ...new Set([
        ...trip.planningInput.selectedPlaceIds,
        ...trip.days.flatMap((day) => day.items.map((item) => item.placeId)),
      ]),
    ];
    const [state, city, places] = await Promise.all([
      this.db.query<{ state: unknown }>(
        'SELECT state FROM trip_state WHERE trip_id=$1 AND owner_id=$2',
        [id, owner],
      ),
      this.places.getCity(trip.planningInput.cityId),
      ids.length ? this.places.getPlaces(ids) : Promise.resolve([]),
    ]);
    const forecast = await this.weather.forecast(
      city?.adcode ?? '',
      trip.planningInput.startDate,
      trip.planningInput.endDate,
    );
    const stays = readStays(state.rows[0]?.state).items;
    const suggestions: PackingSuggestions = {
      method: 'rules',
      generatedAt: new Date().toISOString(),
      weather: forecast,
      items: buildPackingSuggestions(
        trip,
        places.filter((place) => place.cityId === trip.planningInput.cityId),
        stays,
        forecast,
      ),
    };
    return { trip, suggestions };
  }
  async list(owner: string, id: string): Promise<PackingList> {
    await this.trips.get(owner, id);
    const result = await this.db.query<{ state: unknown }>(
      'SELECT state FROM trip_state WHERE trip_id=$1 AND owner_id=$2',
      [id, owner],
    );
    return {
      items: normalize(result.rows[0]?.state).packing,
      reminder: normalize(result.rows[0]?.state).packingReminder,
    };
  }
  async add(owner: string, id: string, input: AddPackingItems) {
    let items: TripPackingItem[] = [];
    let revision: number | undefined;
    if (input.suggestionIds?.length) {
      const context = await this.context(owner, id);
      revision = context.trip.revision;
      items = input.suggestionIds.map((suggestionId) => {
        const suggestion = context.suggestions.items.find((item) => item.id === suggestionId);
        if (!suggestion)
          throw new ApiError('VALIDATION_ERROR', '建议已变化，请更新建议后重新选择', 400);
        return { id: 'suggested:' + suggestion.id, label: suggestion.label, packed: false };
      });
    } else await this.trips.get(owner, id);
    if (input.label)
      items.push({ id: 'personal:' + randomUUID(), label: input.label, packed: false });
    const candidates = items;
    return this.change(
      owner,
      id,
      (current) => {
        const labelKey = (value: string) =>
          value.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
        const next = [...current];
        for (const item of candidates)
          if (
            !next.some(
              (saved) => saved.id === item.id || labelKey(saved.label) === labelKey(item.label),
            )
          )
            next.push(item);
        if (next.length > 50)
          throw new ApiError('VALIDATION_ERROR', '清单最多保存50件物品，请先移除不需要的物品', 400);
        return next;
      },
      revision,
    );
  }
  async update(owner: string, id: string, itemId: string, packed: boolean) {
    return this.change(owner, id, (current) => {
      if (!current.some((item) => item.id === itemId))
        throw new ApiError('NOT_FOUND', '清单物品不存在，请重新读取', 404);
      return current.map((item) => (item.id === itemId ? { ...item, packed } : item));
    });
  }
  saveReminder(owner: string, id: string, reminder: PackingReminder) {
    return this.change(owner, id, (items) => items, undefined, reminder);
  }
  async remove(owner: string, id: string, itemId: string) {
    return this.change(owner, id, (current) => {
      if (!current.some((item) => item.id === itemId))
        throw new ApiError('NOT_FOUND', '清单物品不存在，请重新读取', 404);
      return current.filter((item) => item.id !== itemId);
    });
  }
  private change(
    owner: string,
    id: string,
    update: (items: TripPackingItem[]) => TripPackingItem[],
    revision?: number,
    reminder?: PackingReminder,
  ): Promise<PackingList> {
    return this.db.transaction(async (client) => {
      const trip = (
        await client.query<{ revision: number }>(
          'SELECT revision FROM trips WHERE id=$1 AND owner_id=$2 FOR UPDATE',
          [id, owner],
        )
      ).rows[0];
      if (!trip) throw new ApiError('NOT_FOUND', '行程不存在', 404);
      if (revision !== undefined && trip.revision !== revision)
        throw new ApiError('REVISION_CONFLICT', '行程已更新，请更新建议后重试', 409);
      await client.query(
        `INSERT INTO trip_state(trip_id,owner_id,state) VALUES($1,$2,'{}'::jsonb) ON CONFLICT(trip_id) DO NOTHING`,
        [id, owner],
      );
      const state = (
        await client.query<{ state: Record<string, unknown> }>(
          'SELECT state FROM trip_state WHERE trip_id=$1 AND owner_id=$2 FOR UPDATE',
          [id, owner],
        )
      ).rows[0].state;
      const items = update(normalize(state).packing);
      const next = {
        ...state,
        packing: items,
        packingReminder: reminder ?? readPackingReminder(state.packingReminder),
      };
      await client.query(
        'UPDATE trip_state SET state=$3::jsonb,updated_at=NOW() WHERE trip_id=$1 AND owner_id=$2',
        [id, owner, JSON.stringify(next)],
      );
      return { items, reminder: next.packingReminder };
    });
  }
}
