import { Controller, Get, Header, Param, ParseUUIDPipe } from '@nestjs/common';
import type { ResolvedProject } from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { MEMBER_READ } from '../../common/access/policies';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ResolveProjectService } from './resolve-project.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('PROJECT_NOT_FOUND') });
/** Sixty links a minute per member (a target): a person following links, not a scan of ids. */
const L_RESOLVE = { id: 'projects.resolve', limit: 60, windowS: 60, key: 'user' } as const;

/** UX-07: which record a bare project id is, for this member. */
@Controller('resolve')
@WebSession()
export class ResolveProjectController {
  constructor(private readonly resolver: ResolveProjectService) {}

  @Get('project/:id')
  @Access(MEMBER_READ)
  @RateLimit(L_RESOLVE)
  @Header('Cache-Control', 'private, no-store')
  resolve(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
  ): Promise<ResolvedProject> {
    return this.resolver.resolve(actor, id);
  }
}
