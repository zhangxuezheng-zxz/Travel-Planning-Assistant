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
import { JsonBodyPipe } from '../common/json-body.pipe';
import { uuid, revision } from './trip-validation';
import { TransportTicketsService } from './transport-tickets.service';
import { transportTicketInput } from './transport-ticket-validation';

@Controller('trips/:tripId/transport-tickets')
@UseGuards(AuthGuard)
export class TransportTicketsController {
  constructor(private readonly tickets: TransportTicketsService) {}
  @Get()
  list(@CurrentUser() u: AuthenticatedUser, @Param('tripId') id: string) {
    return this.tickets.list(u.userId, uuid(id, 'tripId'));
  }
  @Post()
  @HttpCode(200)
  create(
    @CurrentUser() u: AuthenticatedUser,
    @Param('tripId') id: string,
    @Body(new JsonBodyPipe()) body: Record<string, unknown>,
  ) {
    return this.tickets.save(u.userId, uuid(id, 'tripId'), transportTicketInput(body));
  }
  @Patch(':ticketId')
  update(
    @CurrentUser() u: AuthenticatedUser,
    @Param('tripId') id: string,
    @Param('ticketId') ticket: string,
    @Body(new JsonBodyPipe()) body: Record<string, unknown>,
  ) {
    return this.tickets.save(
      u.userId,
      uuid(id, 'tripId'),
      transportTicketInput(body),
      uuid(ticket, 'ticketId'),
    );
  }
  @Delete(':ticketId')
  remove(
    @CurrentUser() u: AuthenticatedUser,
    @Param('tripId') id: string,
    @Param('ticketId') ticket: string,
    @Query('expectedRevision') expected: string,
  ) {
    return this.tickets.remove(
      u.userId,
      uuid(id, 'tripId'),
      uuid(ticket, 'ticketId'),
      revision(/^\d+$/.test(expected ?? '') ? Number(expected) : NaN),
    );
  }
}
