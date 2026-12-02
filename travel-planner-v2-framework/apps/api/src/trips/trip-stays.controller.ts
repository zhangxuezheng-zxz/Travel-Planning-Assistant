import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthenticatedUser } from '../auth/auth.types';
import { JsonBodyPipe, rejectUnknownFields, requiredString } from '../common/json-body.pipe';
import type { TripStayInput } from '@travel/shared' with { 'resolution-mode': 'import' };
import { ApiError } from '../common/api-error';
import { uuid, validateDates } from './trip-validation';
import { TripStaysService } from './trip-stays.service';

function version(raw: unknown) {
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < 0 || raw >= 2147483647)
    throw new ApiError('VALIDATION_ERROR', 'expectedRevision 必须是非负整数', 400);
  return raw;
}
export function stayInput(body: Record<string, unknown>): TripStayInput {
  rejectUnknownFields(body, [
    'expectedRevision',
    'name',
    'address',
    'checkInDate',
    'checkOutDate',
    'poiId',
  ]);
  validateDates(body.checkInDate, body.checkInDate);
  validateDates(body.checkOutDate, body.checkOutDate);
  if (
    typeof body.checkInDate !== 'string' ||
    typeof body.checkOutDate !== 'string' ||
    body.checkInDate >= body.checkOutDate ||
    Date.parse(body.checkOutDate) - Date.parse(body.checkInDate) > 30 * 86400000
  )
    throw new ApiError('INVALID_DATE_RANGE', '退房日期必须晚于入住日期', 400);
  return {
    expectedRevision: version(body.expectedRevision),
    name: requiredString(body.name, 'name', 1, 120),
    address: requiredString(body.address, 'address', 0, 255),
    checkInDate: body.checkInDate as string,
    checkOutDate: body.checkOutDate as string,
    poiId: body.poiId === null ? null : requiredString(body.poiId, 'poiId', 1, 120),
  };
}
@Controller('trips/:tripId')
@UseGuards(AuthGuard)
export class TripStaysController {
  constructor(private readonly stays: TripStaysService) {}
  @Get('stays')
  list(@CurrentUser() user: AuthenticatedUser, @Param('tripId') id: string) {
    return this.stays.list(user.userId, uuid(id, 'tripId'));
  }
  @Get('stay-locations')
  search(
    @CurrentUser() user: AuthenticatedUser,
    @Param('tripId') id: string,
    @Query('keywords') keyword: string,
  ) {
    return this.stays.search(
      user.userId,
      uuid(id, 'tripId'),
      requiredString(keyword, 'keywords', 1, 80),
    );
  }
  @Post('stays')
  @HttpCode(200)
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('tripId') id: string,
    @Body(new JsonBodyPipe()) body: Record<string, unknown>,
  ) {
    return this.stays.save(user.userId, uuid(id, 'tripId'), stayInput(body));
  }
  @Patch('stays/:stayId')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('tripId') id: string,
    @Param('stayId') stayId: string,
    @Body(new JsonBodyPipe()) body: Record<string, unknown>,
  ) {
    return this.stays.save(
      user.userId,
      uuid(id, 'tripId'),
      stayInput(body),
      uuid(stayId, 'stayId'),
    );
  }
  @Delete('stays/:stayId')
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('tripId') id: string,
    @Param('stayId') stayId: string,
    @Query('expectedRevision') expected: string,
  ) {
    if (!/^\d+$/.test(expected ?? ''))
      throw new ApiError('VALIDATION_ERROR', 'expectedRevision 格式不正确', 400);
    return this.stays.remove(
      user.userId,
      uuid(id, 'tripId'),
      version(Number(expected)),
      uuid(stayId, 'stayId'),
    );
  }
}
