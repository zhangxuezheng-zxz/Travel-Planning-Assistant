import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { BExceptionFilter, invalid } from './errors';
import { BIdentityGuard } from './identity';
import type { BRequest } from './identity';
import { AmapLocationService } from '../footprints/amap-location.service';
import { text, coordinates, enumeration, MODES, object, uuid } from './validation';
import { PlacesService } from '../places/places.service';
import { AmapClient } from '../integrations/amap/amap.client';
import { GeoService } from '../integrations/amap/geo.service';
import { RecommendationsService } from '../recommendations/recommendations.service';

@Controller()
@UseGuards(BIdentityGuard)
@UseFilters(BExceptionFilter)
export class BController {
  constructor(
    private readonly places: PlacesService,
    private readonly geo: GeoService,
    private readonly recommendations: RecommendationsService,
    private readonly locations: AmapLocationService,
  ) {}
  @Get('destinations') destinations(@Query() query: unknown) {
    return this.places.destinations(query);
  }
  @Get('places') list(@Query() query: unknown) {
    return this.places.places(query);
  }
  @Post('places/search-online')
  @HttpCode(200)
  async searchOnline(@Body() body: unknown) {
    const q = object(body, ['cityId', 'keyword']);
    const city = await this.places.getCity(uuid(q.cityId));
    const results = await this.locations.searchPlaces(text(q.keyword, 80), city.name);
    return this.places.cacheSearchResults(city, results);
  }
  @Get('places/:id') detail(@Param('id') id: string) {
    return this.places.getPlace(id);
  }
  @Post('routes/preview')
  @HttpCode(200)
  async route(@Body() body: unknown) {
    const value = object(body, ['from', 'to', 'transportMode', 'includePaths', 'cityId']);
    if (value.includePaths !== undefined && typeof value.includePaths !== 'boolean')
      invalid('includePaths 必须为布尔值');
    const from = coordinates(value.from);
    const to = coordinates(value.to);
    const mode = enumeration(value.transportMode, [...MODES, 'cycling'] as const);
    const cityId = value.cityId === undefined ? undefined : uuid(value.cityId);
    const cityCode =
      mode === 'transit' && cityId ? await this.places.getRouteCityCode(cityId) : undefined;
    return this.geo.route(from, to, mode, cityCode, undefined, value.includePaths === true);
  }
  @Post('home/explore')
  @HttpCode(200)
  explore(@Body() body: unknown) {
    return homeExplore(this.geo.mapClient, body);
  }
  @Post('locations/reverse')
  @HttpCode(200)
  reverse(@Body() body: unknown) {
    const value = object(body, ['coordinates']);
    return this.geo.reverse(coordinates(value.coordinates));
  }
  @Post('recommendations/itinerary')
  @HttpCode(200)
  generate(@Body() body: unknown, @Req() request: BRequest) {
    return this.recommendations.generate(body, request.bUserId);
  }
}

export function homeExplore(client: AmapClient, body: unknown) {
  const value = object(body, ['coordinates', 'adcode', 'radiusKm']);
  if (value.adcode !== undefined) {
    if (
      value.coordinates !== undefined ||
      typeof value.adcode !== 'string' ||
      !/^\d{6}$/.test(value.adcode)
    )
      invalid('城市代码无效');
    return client.cityCenter(value.adcode);
  }
  const radiusKm = value.radiusKm === undefined ? 10 : Number(value.radiusKm);
  if (!Number.isInteger(radiusKm) || radiusKm < 1 || radiusKm > 50)
    invalid('radiusKm 必须是 1 到 50 的整数');
  return client.nearby(coordinates(value.coordinates), radiusKm);
}
