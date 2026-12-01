import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthenticatedUser } from '../auth/auth.types';
import { DatabaseService } from '../database/database.service';
import { coordinates, object, text, uuid } from '../b/validation';
import { notFound } from '../b/errors';
import { AmapLocationService } from './amap-location.service';
import { FootprintsService } from './footprints.service';
import { currentShanghaiDate, isValidDate } from './footprints.dto';

function visitDate(value: unknown) {
  if (typeof value !== 'string' || !isValidDate(value) || value > currentShanghaiDate())
    throw new BadRequestException('到访日期无效或晚于今天');
  return value;
}

// Resolve the public visit representation from the same entry used by journals and the map.
const visitFields = `id, catalog_place_id AS "placeId", place_name AS "placeName",
  recorded_on::text AS "visitedOn", city_adcode AS "cityAdcode", created_at AS "createdAt", updated_at AS "updatedAt",
  (SELECT id FROM destinations WHERE level='city' AND adcode=footprint_entries.city_adcode) AS "cityId",
  json_build_object('longitude',longitude,'latitude',latitude,'coordinateSystem',coordinate_system) AS coordinates`;

@Controller('visited-places')
@UseGuards(AuthGuard)
export class VisitedPlacesController {
  constructor(
    private readonly database: DatabaseService,
    private readonly footprints: FootprintsService,
    private readonly amap: AmapLocationService,
  ) {}

  @Post()
  async create(@CurrentUser() user: AuthenticatedUser, @Body() body: unknown) {
    const input = object(body, ['placeId', 'visitedOn', 'placeName', 'coordinates', 'cityId']);
    const date = visitDate(input.visitedOn);
    const id = randomUUID();
    if ('placeId' in input) {
      object(input, ['placeId', 'visitedOn']);
      const saved = await this.database.query(
        `INSERT INTO footprint_entries
        (id,owner_id,catalog_place_id,recorded_on,place_name,place_address,longitude,latitude,coordinate_system,map_longitude,map_latitude,city_adcode,city_name,province_adcode,province_name)
        SELECT $1,$2,p.id,$3,p.name,p.address,p.longitude,p.latitude,'GCJ-02',p.longitude,p.latitude,c.adcode,c.name,s.adcode,s.name
        FROM places p JOIN destinations c ON c.id=p.city_id LEFT JOIN destinations s ON s.id=c.parent_id WHERE p.id=$4
        RETURNING ${visitFields}`,
        [id, user.userId, date, uuid(input.placeId)],
      );
      return saved.rows[0] ?? notFound();
    }
    const name = text(input.placeName, 255);
    const point = coordinates(input.coordinates);
    const cityId = input.cityId === undefined ? null : uuid(input.cityId);
    if (
      cityId &&
      !(
        await this.database.query("SELECT id FROM destinations WHERE id=$1 AND level='city'", [
          cityId,
        ])
      ).rowCount
    )
      throw new BadRequestException('城市不存在');
    const location = await this.amap.resolve(point.longitude, point.latitude, 'GCJ-02', null);
    const saved = await this.database.query(
      `INSERT INTO footprint_entries
      (id,owner_id,recorded_on,place_name,longitude,latitude,coordinate_system,map_longitude,map_latitude,city_adcode,city_name,province_adcode,province_name)
      SELECT $1,$2,$3,$4,$5,$6,'GCJ-02',$5,$6,c.adcode,c.name,s.adcode,s.name FROM (SELECT 1) seed
      LEFT JOIN destinations c ON c.level='city' AND c.adcode=$7 AND ($8::uuid IS NULL OR c.id=$8)
      LEFT JOIN destinations s ON s.id=c.parent_id RETURNING ${visitFields}`,
      [id, user.userId, date, name, point.longitude, point.latitude, location.cityAdcode, cityId],
    );
    return saved.rows[0];
  }

  @Patch(':id')
  async update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: unknown,
  ) {
    const input = object(body, ['placeName', 'visitedOn']);
    if (!Object.keys(input).length) throw new BadRequestException('请提供要更新的字段');
    const result = await this.database.query(
      `UPDATE footprint_entries SET place_name=COALESCE($3,place_name),recorded_on=COALESCE($4,recorded_on),updated_at=CURRENT_TIMESTAMP WHERE id=$1 AND owner_id=$2 RETURNING ${visitFields}`,
      [
        id,
        user.userId,
        'placeName' in input ? text(input.placeName, 255) : null,
        'visitedOn' in input ? visitDate(input.visitedOn) : null,
      ],
    );
    return result.rows[0] ?? notFound();
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentUser() user: AuthenticatedUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.footprints.delete(user.userId, id);
  }
}
