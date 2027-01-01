import { Module } from '@nestjs/common';
import { ApprovalsModule } from '../projects/approvals.module';
import { ProjectsModule } from '../projects/projects.module';
import { FromBoardsService } from './from-boards.service';
import { SavedNotesService } from './saved-notes.service';
import { HomeProjectsController } from './home-projects.controller';
import { HomeProjectTeamService } from './home-project-team.service';
import { ProjectRequirementsController } from './requirements.controller';
import { RequirementsService } from './requirements.service';
import { HomeProjectsService } from './home-projects.service';
import { HomeProjectActivityService } from './home-project-activity.service';
import { ProjectBrainService } from './project-brain.service';
import { ProjectContextController } from './project-context.controller';
import { ProjectContextService } from './project-context.service';
import { LastOpenedController } from './last-opened.controller';
import { LastOpenedService } from './last-opened.service';
import { NextStepController, ProjectCardsController } from './next-step.controller';
import { NextStepService } from './next-step.service';
import { BrainPanelService } from './brain-panel.service';
import { ProjectJourneyController } from './project-journey.controller';
import { ProjectJourneyService } from './project-journey.service';
import { ProjectProgressService } from './project-progress.service';

/** BF-081 running DS-009: home projects, the list above plans (`PlansModule` imports it). */
@Module({
  imports: [ApprovalsModule, ProjectsModule],
  controllers: [
    HomeProjectsController,
    LastOpenedController,
    NextStepController,
    ProjectCardsController,
    ProjectContextController,
    ProjectJourneyController,
    ProjectRequirementsController,
  ],
  providers: [
    HomeProjectsService,
    FromBoardsService,
    SavedNotesService,
    HomeProjectTeamService,
    RequirementsService,
    ProjectBrainService,
    ProjectContextService,
    HomeProjectActivityService,
    ProjectProgressService,
    LastOpenedService,
    NextStepService,
    ProjectJourneyService,
    BrainPanelService,
  ],
  exports: [HomeProjectsService],
})
export class HomeProjectsModule {}
