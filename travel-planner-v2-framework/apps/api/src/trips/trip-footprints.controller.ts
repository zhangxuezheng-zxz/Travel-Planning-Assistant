import { Controller, Get, Header, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import type { AuthenticatedUser } from '../auth/auth.types';
import { TripFootprintsService } from './trip-footprints.service';
import { uuid } from './trip-validation';

/**
 * 行程一键关联足迹。
 *
 * GET 用来在页面上显示“已关联 N 条”；POST 幂等，可以重复调用：
 * 已关联的跳过、同地点同日期的已有足迹直接认领、其余才新建。
 */
@Controller('trips/:tripId/footprints')
@UseGuards(AuthGuard)
export class TripFootprintsController {
  constructor(private readonly footprints: TripFootprintsService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  overview(@CurrentUser() user: AuthenticatedUser, @Param('tripId') tripId: string) {
    return this.footprints.overview(user.userId, uuid(tripId, 'tripId'));
  }

  @Post()
  @HttpCode(200)
  sync(@CurrentUser() user: AuthenticatedUser, @Param('tripId') tripId: string) {
    return this.footprints.sync(user.userId, uuid(tripId, 'tripId'));
  }
}
