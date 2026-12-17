import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { BoardsModule } from '../boards/boards.module';
import { DiscoveryModule } from '../discovery/discovery.module';
import { ProjectRecordModule } from '../project-record/project-record.module';
import { ProjectsModule } from '../projects/projects.module';
import { HomeContinueController } from './home.controller';
import { HomeContinueService } from './home-continue.service';
import { MeHomeController } from './me-home.controller';
import { MeHomeMoreService } from './me-home-more.service';
import { MeHomeService } from './me-home.service';

/**
 * A1 Home hub: reads across discovery, boards and AI for H-11. Depends on those modules, never the
 * reverse, so Home can grow a source per Amendment A area (orders with A7) without touching them.
 */
@Module({
  imports: [DiscoveryModule, BoardsModule, AiModule, ProjectsModule, ProjectRecordModule],
  controllers: [HomeContinueController, MeHomeController],
  providers: [HomeContinueService, MeHomeService, MeHomeMoreService],
})
export class HomeModule {}
