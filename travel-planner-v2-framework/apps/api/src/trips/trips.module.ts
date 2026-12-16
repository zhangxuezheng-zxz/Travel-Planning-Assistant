import { Module } from '@nestjs/common';
import { TransportTicketsController } from './transport-tickets.controller';
import { TransportTicketsService } from './transport-tickets.service';
import { TripLogisticsService } from './trip-logistics.service';
import {
  TripReplanJobsController,
  TripVerifiedPlansController,
} from './trip-replan-jobs.controller';
import { TripReplanJobsService } from './trip-replan-jobs.service';
import { TripPreparationService } from './trip-preparation.service';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database/database.module';
import { FootprintsModule } from '../footprints/footprints.module';
import { ProposalsRepository } from '../recommendations/proposals.repository';
import { BPlacesCatalog } from './places-catalog';
import { BProposalReader, ProposalReader } from './proposal-reader';
import { TripCatalog } from './trip-catalog';
import { TripRepository, PostgresTripRepository } from './trip.repository';
import { TripStateService } from './trip-state.service';
import { TripsController } from './trips.controller';
import { TripCoversService } from './trip-covers.service';
import { TripsService } from './trips.service';
import { TripFootprintsController } from './trip-footprints.controller';
import { TripFootprintsService } from './trip-footprints.service';
import { TripActivitiesService } from './trip-activities.service';
import { TripAdditionsController } from './trip-additions.controller';
import { PlacesRepository } from '../places/places.repository';
import { TripChatContextService } from './trip-chat-context.service';
import { TripStaysService } from './trip-stays.service';
import { TripStaysController } from './trip-stays.controller';
import { TripPackingService } from './trip-packing.service';
import { TripPackingController } from './trip-packing.controller';
import { PackingWeatherService } from './packing-weather.service';
import { ConfigModule } from '../config/config.module';

@Module({
  imports: [AuthModule, DatabaseModule, FootprintsModule, ConfigModule],
  controllers: [
    TripReplanJobsController,
    TripVerifiedPlansController,
    TransportTicketsController,
    TripsController,
    TripAdditionsController,
    TripStaysController,
    TripPackingController,
    TripFootprintsController,
  ],
  providers: [
    TripReplanJobsService,
    TripPreparationService,
    TransportTicketsService,
    TripLogisticsService,
    TripsService,
    TripCoversService,
    TripChatContextService,
    TripStaysService,
    TripPackingService,
    PackingWeatherService,
    PlacesRepository,
    TripActivitiesService,
    TripStateService,
    TripFootprintsService,
    ProposalsRepository,
    { provide: TripRepository, useClass: PostgresTripRepository },
    { provide: TripCatalog, useClass: BPlacesCatalog },
    { provide: ProposalReader, useClass: BProposalReader },
  ],
  exports: [TripsService],
})
export class TripsModule {}
