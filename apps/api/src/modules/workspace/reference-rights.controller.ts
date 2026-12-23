import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import type { IdeaReferenceRights } from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { WorkspaceReferencesService } from './workspace-references.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const HOMEOWNER = { realm: 'app', auth: 'session', states: ['active'], role: 'homeowner' } as const;

const AI_READ = {
  id: 'L-40',
  limit: 120,
  windowS: 60,
  key: 'user',
  limitSetting: 'ai_read_per_min',
} as const;

/** AI-07 (FR-7, `mvx_ai_references`): whether an idea's picture may be used as a reference. */
@Controller('ideas')
export class ReferenceRightsController {
  constructor(private readonly references: WorkspaceReferencesService) {}

  @Get(':id/reference-rights')
  @Access(HOMEOWNER)
  @WebSession()
  @RateLimit(AI_READ)
  rights(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
  ): Promise<IdeaReferenceRights> {
    return this.references.ideaRights(actor, id);
  }
}
