import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthenticatedUser } from '../auth/auth.types';
import type { AddPackingItems } from '@travel/shared' with { 'resolution-mode': 'import' };
import { JsonBodyPipe, rejectUnknownFields, requiredString } from '../common/json-body.pipe';
import { ApiError } from '../common/api-error';
import { uuid } from './trip-validation';
import { TripPackingService } from './trip-packing.service';
import { packingReminderInput } from './packing-reminder';

export function packingAddInput(body: Record<string, unknown>): AddPackingItems {
  rejectUnknownFields(body, ['suggestionIds', 'label']);
  let suggestionIds: string[] | undefined;
  if ('suggestionIds' in body) {
    if (
      !Array.isArray(body.suggestionIds) ||
      body.suggestionIds.length > 50 ||
      body.suggestionIds.some(
        (value) => typeof value !== 'string' || !/^[-a-z0-9]{1,40}$/.test(value),
      ) ||
      new Set(body.suggestionIds).size !== body.suggestionIds.length
    )
      throw new ApiError('VALIDATION_ERROR', '建议ID格式不正确或存在重复', 400);
    suggestionIds = body.suggestionIds as string[];
  }
  const label = 'label' in body ? requiredString(body.label, 'label', 1, 60) : undefined;
  if (!suggestionIds?.length && !label)
    throw new ApiError('VALIDATION_ERROR', '请先选择建议或填写物品名称', 400);
  return { suggestionIds, label };
}
@Controller('trips/:tripId')
@UseGuards(AuthGuard)
export class TripPackingController {
  constructor(private readonly packing: TripPackingService) {}
  @Patch('packing-reminder')
  reminder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('tripId') id: string,
    @Body(new JsonBodyPipe()) body: Record<string, unknown>,
  ) {
    return this.packing.saveReminder(user.userId, uuid(id, 'tripId'), packingReminderInput(body));
  }
  @Get('packing-suggestions')
  @Header('Cache-Control', 'private, no-store')
  suggestions(@CurrentUser() user: AuthenticatedUser, @Param('tripId') id: string) {
    return this.packing.suggestions(user.userId, uuid(id, 'tripId'));
  }
  @Get('packing-items')
  @Header('Cache-Control', 'private, no-store')
  list(@CurrentUser() user: AuthenticatedUser, @Param('tripId') id: string) {
    return this.packing.list(user.userId, uuid(id, 'tripId'));
  }
  @Post('packing-items')
  @HttpCode(200)
  add(
    @CurrentUser() user: AuthenticatedUser,
    @Param('tripId') id: string,
    @Body(new JsonBodyPipe()) body: Record<string, unknown>,
  ) {
    return this.packing.add(user.userId, uuid(id, 'tripId'), packingAddInput(body));
  }
  @Patch('packing-items/:itemId')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('tripId') id: string,
    @Param('itemId') itemId: string,
    @Body(new JsonBodyPipe()) body: Record<string, unknown>,
  ) {
    rejectUnknownFields(body, ['packed']);
    if (typeof body.packed !== 'boolean')
      throw new ApiError('VALIDATION_ERROR', 'packed 必须是布尔值', 400);
    return this.packing.update(
      user.userId,
      uuid(id, 'tripId'),
      requiredString(itemId, 'itemId', 1, 100),
      body.packed,
    );
  }
  @Delete('packing-items/:itemId')
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('tripId') id: string,
    @Param('itemId') itemId: string,
  ) {
    return this.packing.remove(
      user.userId,
      uuid(id, 'tripId'),
      requiredString(itemId, 'itemId', 1, 100),
    );
  }
}
