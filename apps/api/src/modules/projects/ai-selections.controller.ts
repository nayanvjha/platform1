import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  AiSelectionCreate,
  AiSelectionPatch,
  AiSelectionTargetQuery,
  type AiSelectionList,
  type AiSelectionTarget,
  type AiSelectionWrite,
} from '@tatva/contracts';
import type { Response } from 'express';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { MEMBER_READ, MEMBER_WRITE } from '../../common/access/policies';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { AiSelectionsService } from './ai-selections.service';

const projectUuid = new ParseUUIDPipe({
  exceptionFactory: () => new ApiError('PROJECT_NOT_FOUND'),
});
const selectionUuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const L_READ = { id: 'projects.ai_selections.read', limit: 120, windowS: 60, key: 'user' } as const;
const L_WRITE = {
  id: 'projects.ai_selections.write',
  limit: 60,
  windowS: 60,
  key: 'user',
} as const;

/** INT-02: Tatva AI choices on a home project. FEATURE_OFF while `mvx_ai_project_records` is off. */
@Controller('home-projects/:id/ai-selections')
@WebSession()
export class AiSelectionsController {
  constructor(private readonly selections: AiSelectionsService) {}

  @Get()
  @Access(MEMBER_READ)
  @RateLimit(L_READ)
  list(
    @CurrentUser() actor: UserActor,
    @Param('id', projectUuid) id: string,
  ): Promise<AiSelectionList> {
    return this.selections.list(actor, id);
  }

  @Post()
  @Access(MEMBER_WRITE)
  @RateLimit(L_WRITE)
  async create(
    @CurrentUser() actor: UserActor,
    @Param('id', projectUuid) id: string,
    @Body(new ZodPipe(AiSelectionCreate)) body: AiSelectionCreate,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AiSelectionWrite> {
    const r = await this.selections.create(actor, id, body);
    res.status(r.created ? 201 : 200);
    return r.body;
  }

  @Patch(':selectionId')
  @Access(MEMBER_WRITE)
  @RateLimit(L_WRITE)
  update(
    @CurrentUser() actor: UserActor,
    @Param('id', projectUuid) id: string,
    @Param('selectionId', selectionUuid) selectionId: string,
    @Body(new ZodPipe(AiSelectionPatch)) body: AiSelectionPatch,
  ): Promise<AiSelectionWrite> {
    return this.selections.update(actor, id, selectionId, body);
  }

  @Delete(':selectionId')
  @HttpCode(204)
  @Access(MEMBER_WRITE)
  @RateLimit(L_WRITE)
  remove(
    @CurrentUser() actor: UserActor,
    @Param('id', projectUuid) id: string,
    @Param('selectionId', selectionUuid) selectionId: string,
  ): Promise<void> {
    return this.selections.remove(actor, id, selectionId);
  }

  @Post(':selectionId/undo')
  @HttpCode(200)
  @Access(MEMBER_WRITE)
  @RateLimit(L_WRITE)
  undo(
    @CurrentUser() actor: UserActor,
    @Param('id', projectUuid) id: string,
    @Param('selectionId', selectionUuid) selectionId: string,
  ): Promise<AiSelectionWrite> {
    return this.selections.undo(actor, id, selectionId);
  }
}

/** INT-02: where one press would put a picture. Declared apart from the project routes: no project yet. */
@Controller('me/ai-selections')
@WebSession()
export class AiSelectionTargetController {
  constructor(private readonly selections: AiSelectionsService) {}

  @Get('target')
  @Access(MEMBER_READ)
  @RateLimit(L_READ)
  target(
    @CurrentUser() actor: UserActor,
    @Query(new ZodPipe(AiSelectionTargetQuery)) q: AiSelectionTargetQuery,
  ): Promise<AiSelectionTarget> {
    return this.selections.target(actor, q.redesign_version_id);
  }
}
