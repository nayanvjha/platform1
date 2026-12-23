import { Module } from '@nestjs/common';
import { AppealsController } from './appeals.controller';
import { AppealsService } from './appeals.service';
import { SafetyController } from './safety.controller';
import { BlocksService } from './blocks.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { ReportsService } from './reports.service';
import { RightsNoticesController } from './rights-notices.controller';
import { RightsNoticesService } from './rights-notices.service';

/** A12 Safety (08 §2.13): blocks and reports (P10). */
@Module({
  imports: [NotificationsModule],
  controllers: [SafetyController, RightsNoticesController, AppealsController],
  providers: [BlocksService, ReportsService, RightsNoticesService, AppealsService],
  exports: [BlocksService, ReportsService],
})
export class SafetyModule {}
