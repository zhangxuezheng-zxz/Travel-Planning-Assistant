import { ConfigModule } from '../config/config.module';
import { ReminderService } from './reminder.service';
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database/database.module';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  imports: [ConfigModule, AuthModule, DatabaseModule],
  controllers: [UsersController],
  providers: [UsersService, ReminderService],
})
export class UsersModule {}
