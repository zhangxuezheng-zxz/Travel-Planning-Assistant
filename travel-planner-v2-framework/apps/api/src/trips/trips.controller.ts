import {
  HttpCode,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
  Delete,
  Header,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthenticatedUser } from '../auth/auth.types';
import { JsonBodyPipe, rejectUnknownFields } from '../common/json-body.pipe';
import { TripCoversService } from './trip-covers.service';
import { TripsService } from './trips.service';
import { TripStateService } from './trip-state.service';
import { TripChatContextService } from './trip-chat-context.service';
import {
  createInput,
  patchInput,
  selectionsInput,
  uuid,
  pagination,
  revision,
  scheduleInput,
  replanInput,
} from './trip-validation';
@Controller('trips')
@UseGuards(AuthGuard)
export class TripsController {
  constructor(
    private readonly covers: TripCoversService,
    private readonly trips: TripsService,
    private readonly state: TripStateService,
    private readonly chatContext: TripChatContextService,
  ) {}
  @Get(':id/cover-options')
  coverOptions(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Query('placeIds') placeIds?: string,
  ) {
    const requested =
      typeof placeIds === 'string'
        ? placeIds.split(',', 6).map((value) => uuid(value, 'placeId'))
        : undefined;
    return this.covers.options(user.userId, uuid(id, 'id'), requested);
  }
  @Get(':id/state')
  getState(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.state.get(user.userId, uuid(id, 'id'));
  }
  @Get(':id/logistics')
  logistics(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.trips.logisticsDetails(user.userId, uuid(id, 'id'));
  }
  @Post(':id/replan')
  @HttpCode(200)
  replan(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new JsonBodyPipe()) body: Record<string, unknown>,
  ) {
    const input = replanInput(body);
    return this.trips.replan(user.userId, uuid(id, 'id'), input.expectedRevision, input.placeIds);
  }
  @Put(':id/state')
  @HttpCode(200)
  saveState(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new JsonBodyPipe()) body: Record<string, unknown>,
  ) {
    return this.state.save(user.userId, uuid(id, 'id'), body);
  }
  @Delete(':id')
  @HttpCode(204)
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Query('expectedRevision') expectedRevision: string,
  ) {
    return this.trips.remove(user.userId, uuid(id, 'id'), revision(Number(expectedRevision)));
  }
  @Post()
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new JsonBodyPipe()) body: Record<string, unknown>,
  ) {
    return this.trips.create(user.userId, createInput(body));
  }
  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('page') page?: string,
    @Query('pageSize') size?: string,
  ) {
    const p = pagination(page, size);
    return this.trips.list(user.userId, p.page, p.pageSize);
  }
  // 固定路径必须注册在 :id 之前，避免被当作行程 UUID。
  @Get('chat-context')
  @Header('Cache-Control', 'private, no-store')
  contextForChat(@CurrentUser() user: AuthenticatedUser, @Query() query: Record<string, unknown>) {
    rejectUnknownFields(query, ['page', 'pageSize']);
    const p = pagination(query.page, query.pageSize);
    return this.chatContext.list(user.userId, p.page, p.pageSize);
  }
  @Get(':id')
  get(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.trips.get(user.userId, uuid(id, 'id'));
  }
  @Patch(':id')
  patch(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new JsonBodyPipe()) body: Record<string, unknown>,
  ) {
    return this.trips.update(user.userId, uuid(id, 'id'), patchInput(body));
  }
  @Put(':id/selections')
  selections(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new JsonBodyPipe()) body: Record<string, unknown>,
  ) {
    return this.trips.selections(user.userId, uuid(id, 'id'), selectionsInput(body));
  }
  @Post(':id/apply-proposal')
  @HttpCode(200)
  apply(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new JsonBodyPipe()) body: Record<string, unknown>,
  ) {
    rejectUnknownFields(body, ['expectedRevision', 'proposalId']);
    return this.trips.applyProposal(
      user.userId,
      uuid(id, 'id'),
      revision(body.expectedRevision),
      uuid(body.proposalId, 'proposalId'),
    );
  }
  @Put(':id/schedule')
  schedule(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new JsonBodyPipe()) body: Record<string, unknown>,
  ) {
    rejectUnknownFields(body, ['expectedRevision', 'days']);
    return this.trips.updateSchedule(
      user.userId,
      uuid(id, 'id'),
      revision(body.expectedRevision),
      scheduleInput(body.days),
    );
  }
}
