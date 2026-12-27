import { Module } from '@nestjs/common';
import { ProjectRecordModule } from '../project-record/project-record.module';
import { CostSheetService } from './cost-sheet.service';
import { FirmTodayService } from '../firms/firm-today.service';
import { RoomEngineModule } from '../room-engine/room-engine.module';
import { FirmEngineService } from './firm-engine.service';
import { IntelligenceController } from './intelligence.controller';
import { IntelligenceService } from './intelligence.service';
import { ProposalLinkController } from './proposal-link.controller';
import { ProposalService } from './proposal.service';

/** Tatva Intelligence work kept by a firm, behind `lab_firms`. */
@Module({
  imports: [ProjectRecordModule, RoomEngineModule],
  controllers: [IntelligenceController, ProposalLinkController],
  providers: [
    FirmEngineService,
    IntelligenceService,
    CostSheetService,
    ProposalService,
    FirmTodayService,
  ],
})
export class IntelligenceModule {}
