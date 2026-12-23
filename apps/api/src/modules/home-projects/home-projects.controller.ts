import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  CreateHomeProject,
  CreateHomeProjectStep,
  DuplicateHomeProject,
  HomeProjectActivityQuery,
  HomeProjectFromBoards,
  type HomeProjectFromBoardsResult,
  type ProjectSavedNotes,
  HomeProjectDetailQuery,
  HomeProjectListQuery,
  UpdateHomeProject,
  UpdateHomeProjectStep,
  type HomeProjectActivity,
  type HomeProjectDetail,
  type HomeProjectList,
  type HomeProjectPeople,
  type HomeProjectSteps,
  type ProjectBrain,
  type ProjectProgress,
} from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import type { Response } from 'express';
import { FromBoardsService } from './from-boards.service';
import { SavedNotesService } from './saved-notes.service';
import { HomeProjectTeamService } from './home-project-team.service';
import { HomeProjectsService } from './home-projects.service';
import { HomeProjectActivityService } from './home-project-activity.service';
import { ProjectBrainService } from './project-brain.service';
import { ProjectProgressService } from './project-progress.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const READ = {
  realm: 'app',
  auth: 'session',
  states: ['active', 'suspended'],
  role: 'any',
} as const;
const WRITE = { realm: 'app', auth: 'session', states: ['active'], role: 'any' } as const;
/** Writes share the plan write rate (`limits.rate.design_write_per_min`, L-PLAN). */
const L_PLAN = {
  id: 'L-PLAN',
  limit: 60,
  windowS: 60,
  key: 'user',
  limitSetting: 'design_write_per_min',
} as const;

/** UX-06: "Make this a project" from saved boards, 20 a minute per member. */
const L_FROM_BOARDS = {
  id: 'home-projects.from-boards',
  limit: 20,
  windowS: 60,
  key: 'user',
} as const;

/**
 * BF-081 running DS-009: home projects, the list above plans. Owner only, behind
 * `features.plan_studio` (404 when off), and reachable with the web session (DS-008).
 */
@Controller('home-projects')
@WebSession()
export class HomeProjectsController {
  constructor(
    private readonly projects: HomeProjectsService,
    private readonly team: HomeProjectTeamService,
    private readonly brain: ProjectBrainService,
    private readonly activity: HomeProjectActivityService,
    private readonly progress: ProjectProgressService,
    private readonly fromBoards: FromBoardsService,
    private readonly savedNotes: SavedNotesService,
  ) {}

  /**
   * UX-06: link the member's own boards to a new project or to one they can edit (behind
   * `smc_journey` and `project_spine`, not `plan_studio`). 201 when a board was linked, 200 when
   * every board was already there.
   */
  @Post('from-boards')
  @Access(WRITE)
  @RateLimit(L_FROM_BOARDS)
  async createFromBoards(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(HomeProjectFromBoards)) body: HomeProjectFromBoards,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<HomeProjectFromBoardsResult> {
    const result = await this.fromBoards.run(actor, body, key);
    res.status(result.status);
    if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
    return result.body;
  }

  @Get()
  @Access(READ)
  list(
    @CurrentUser() actor: UserActor,
    @Query(new ZodPipe(HomeProjectListQuery)) query: HomeProjectListQuery,
  ): Promise<HomeProjectList> {
    return this.projects.list(actor, query);
  }

  @Post()
  @Access(WRITE)
  @RateLimit(L_PLAN)
  create(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(CreateHomeProject)) body: CreateHomeProject,
  ): Promise<HomeProjectDetail> {
    return this.projects.create(actor, body);
  }

  @Get(':id')
  @Access(READ)
  get(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Query(new ZodPipe(HomeProjectDetailQuery)) query: HomeProjectDetailQuery,
  ): Promise<HomeProjectDetail> {
    return this.projects.get(actor, id, query.include === 'plan_label');
  }

  @Patch(':id')
  @Access(WRITE)
  @RateLimit(L_PLAN)
  update(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(UpdateHomeProject)) body: UpdateHomeProject,
  ): Promise<HomeProjectDetail> {
    return this.projects.update(actor, id, body);
  }

  @Post(':id/duplicate')
  @Access(WRITE)
  @RateLimit(L_PLAN)
  duplicate(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(DuplicateHomeProject)) body: DuplicateHomeProject,
  ): Promise<HomeProjectDetail> {
    return this.projects.duplicate(actor, id, body);
  }

  @Post(':id/archive')
  @Access(WRITE)
  @RateLimit(L_PLAN)
  @HttpCode(200)
  archive(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
  ): Promise<HomeProjectDetail> {
    return this.projects.archive(actor, id, true);
  }

  @Post(':id/restore')
  @Access(WRITE)
  @RateLimit(L_PLAN)
  @HttpCode(200)
  restore(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
  ): Promise<HomeProjectDetail> {
    return this.projects.archive(actor, id, false);
  }

  @Delete(':id')
  @Access(WRITE)
  @RateLimit(L_PLAN)
  @HttpCode(204)
  async remove(@CurrentUser() actor: UserActor, @Param('id', uuid) id: string): Promise<void> {
    await this.projects.remove(actor, id);
  }
  // EC-018 (spec EC-J-01, EC-J-06, 12.11 rule 1): the people on the project and its checklist.

  /**
   * P2.3 (design parity 027): the Project Brain, a read-only synthesis computed on read from the
   * project's existing records. Any member reads it (need `view`, as the brief); a stranger gets 404.
   */
  @Get(':id/brain')
  @Access(READ)
  readBrain(@CurrentUser() actor: UserActor, @Param('id', uuid) id: string): Promise<ProjectBrain> {
    return this.brain.read(actor, id);
  }

  /** 023, 026: what happened on the project, read from the dated records it already keeps. */
  @Get(':id/activity')
  @Access(READ)
  readActivity(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Query(new ZodPipe(HomeProjectActivityQuery)) query: HomeProjectActivityQuery,
  ): Promise<HomeProjectActivity> {
    return this.activity.read(actor, id, query);
  }

  /** UX-06 FR-7: the caller's own "Liked because" notes on the boards linked to this project. */
  @Get(':id/saved-notes')
  @Access(READ)
  readSavedNotes(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
  ): Promise<ProjectSavedNotes> {
    return this.savedNotes.read(actor, id);
  }

  /** SMC-26: the counts behind the journey card. Any member reads them; a stranger gets 404. */
  @Get(':id/progress')
  @Access(READ)
  readProgress(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
  ): Promise<ProjectProgress> {
    return this.progress.read(actor, id);
  }

  @Get(':id/people')
  @Access(READ)
  people(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
  ): Promise<HomeProjectPeople> {
    return this.team.people(actor, id);
  }

  @Get(':id/steps')
  @Access(READ)
  steps(@CurrentUser() actor: UserActor, @Param('id', uuid) id: string): Promise<HomeProjectSteps> {
    return this.team.steps(actor, id);
  }

  @Post(':id/steps')
  @Access(WRITE)
  @RateLimit(L_PLAN)
  @HttpCode(201)
  addStep(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(CreateHomeProjectStep)) body: CreateHomeProjectStep,
  ): Promise<HomeProjectSteps> {
    return this.team.addStep(actor, id, body);
  }

  @Patch(':id/steps/:stepId')
  @Access(WRITE)
  @RateLimit(L_PLAN)
  updateStep(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('stepId', uuid) stepId: string,
    @Body(new ZodPipe(UpdateHomeProjectStep)) body: UpdateHomeProjectStep,
  ): Promise<HomeProjectSteps> {
    return this.team.updateStep(actor, id, stepId, body);
  }

  @Delete(':id/steps/:stepId')
  @Access(WRITE)
  @RateLimit(L_PLAN)
  @HttpCode(204)
  async removeStep(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('stepId', uuid) stepId: string,
  ): Promise<void> {
    await this.team.removeStep(actor, id, stepId);
  }
}
