import { Body, Controller, Get, Header, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthenticatedUser } from '../auth/auth.types';
import { JsonBodyPipe, rejectUnknownFields } from '../common/json-body.pipe';
import { ApiError } from '../common/api-error';
import { replanInput, uuid } from './trip-validation';
import { TripReplanJobsService } from './trip-replan-jobs.service';
import { TripPreparationService } from './trip-preparation.service';
import { revision } from './trip-validation';

@Controller('trips/:id/replan-jobs')
@UseGuards(AuthGuard)
export class TripReplanJobsController {
  constructor(private readonly jobs: TripReplanJobsService) {}
  @Post('prepare')
  @HttpCode(202)
  prepare(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new JsonBodyPipe()) body: Record<string, unknown>,
  ) {
    rejectUnknownFields(body, ['expectedRevision', 'placeIds', 'refine']);
    if (body.refine !== undefined && typeof body.refine !== 'boolean')
      throw new ApiError('VALIDATION_ERROR', 'refine 必须为布尔值', 400);
    const input = replanInput({
      expectedRevision: body.expectedRevision,
      ...('placeIds' in body ? { placeIds: body.placeIds } : {}),
    });
    return this.jobs.start(
      user.userId,
      uuid(id, 'id'),
      input.expectedRevision,
      input.placeIds,
      body.refine === true,
      true,
    );
  }
  @Post()
  @HttpCode(202)
  start(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new JsonBodyPipe()) body: Record<string, unknown>,
  ) {
    rejectUnknownFields(body, ['expectedRevision', 'placeIds', 'refine']);
    if (body.refine !== undefined && typeof body.refine !== 'boolean')
      throw new ApiError('VALIDATION_ERROR', 'refine 必须为布尔值', 400);
    const input = replanInput({
      expectedRevision: body.expectedRevision,
      ...('placeIds' in body ? { placeIds: body.placeIds } : {}),
    });
    return this.jobs.start(
      user.userId,
      uuid(id, 'id'),
      input.expectedRevision,
      input.placeIds,
      body.refine === true,
    );
  }
  @Get(':jobId')
  @Header('Cache-Control', 'private, no-store')
  get(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('jobId') jobId: string,
  ) {
    return this.jobs.get(user.userId, uuid(id, 'id'), uuid(jobId, 'jobId'));
  }
  @Post(':jobId/cancel')
  @HttpCode(200)
  cancel(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('jobId') jobId: string,
    @Body(new JsonBodyPipe()) body: Record<string, unknown>,
  ) {
    rejectUnknownFields(body, []);
    return this.jobs.cancel(user.userId, uuid(id, 'id'), uuid(jobId, 'jobId'));
  }
}

@Controller('trips/:id/verified-plans')
@UseGuards(AuthGuard)
export class TripVerifiedPlansController {
  constructor(private readonly preparation: TripPreparationService) {}
  @Post(':planId/apply')
  @HttpCode(200)
  apply(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('planId') planId: string,
    @Body(new JsonBodyPipe()) body: Record<string, unknown>,
  ) {
    rejectUnknownFields(body, ['expectedRevision']);
    return this.preparation.apply(
      user.userId,
      uuid(id, 'id'),
      uuid(planId, 'planId'),
      revision(body.expectedRevision),
    );
  }
}
