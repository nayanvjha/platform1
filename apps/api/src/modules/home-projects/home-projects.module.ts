import { Module } from '@nestjs/common';
import { ApprovalsModule } from '../projects/approvals.module';
import { ProjectsModule } from '../projects/projects.module';
import { HomeProjectsController } from './home-projects.controller';
import { HomeProjectTeamService } from './home-project-team.service';
import { ProjectRequirementsController } from './requirements.controller';
import { RequirementsService } from './requirements.service';
import { HomeProjectsService } from './home-projects.service';
import { HomeProjectActivityService } from './home-project-activity.service';
import { ProjectBrainService } from './project-brain.service';
import { ProjectProgressService } from './project-progress.service';

/** BF-081 running DS-009: home projects, the list above plans (`PlansModule` imports it). */
@Module({
  imports: [ApprovalsModule, ProjectsModule],
  controllers: [HomeProjectsController, ProjectRequirementsController],
  providers: [
    HomeProjectsService,
    HomeProjectTeamService,
    RequirementsService,
    ProjectBrainService,
    HomeProjectActivityService,
    ProjectProgressService,
  ],
  exports: [HomeProjectsService],
})
export class HomeProjectsModule {}
