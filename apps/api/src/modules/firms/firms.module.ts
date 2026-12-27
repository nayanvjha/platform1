import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { FilesModule } from '../files/files.module';
import { PlansModule } from '../plans/plans.module';
import { ProjectRecordModule } from '../project-record/project-record.module';
import { RoomEngineModule } from '../room-engine/room-engine.module';
import { FirmEngineService } from '../intelligence/firm-engine.service';
import { FirmFilesController } from './firm-files.controller';
import { FirmFilesService } from './firm-files.service';
import { FirmJobsService } from './firm-jobs.service';
import { FirmPrivacyController } from './firm-privacy.controller';
import { FirmPrivacyService } from './firm-privacy.service';
import { FirmRatesController } from './firm-rates.controller';
import { FirmRatesService } from './firm-rates.service';
import { FirmActualsService } from './firm-actuals.service';
import { FirmPilotController } from './firm-pilot.controller';
import { FirmSiteController } from './firm-site.controller';
import { FirmSiteService } from './firm-site.service';
import { FirmTimingService } from './firm-timing.service';
import { FirmsController } from './firms.controller';
import { FirmsService } from './firms.service';
import { FirmSupportController } from './firm-support.controller';
import { FirmSupportService } from './firm-support.service';

/** Firms, their staff and their private clients and outside jobs, behind `lab_firms`. */
@Module({
  imports: [AuthModule, FilesModule, PlansModule, ProjectRecordModule, RoomEngineModule],
  controllers: [
    FirmsController,
    FirmRatesController,
    FirmSupportController,
    FirmPrivacyController,
    FirmFilesController,
    FirmPilotController,
    FirmSiteController,
  ],
  providers: [
    FirmEngineService,
    FirmsService,
    FirmJobsService,
    FirmRatesService,
    FirmSupportService,
    FirmPrivacyService,
    FirmFilesService,
    FirmTimingService,
    FirmActualsService,
    FirmSiteService,
  ],
})
export class FirmsModule {}
