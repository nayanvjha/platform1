import { createHash } from 'node:crypto';
import { Controller, Get, Param, ParseUUIDPipe, Query, Req, Res } from '@nestjs/common';
import { ProjectContextQuery, type ProjectContext } from '@tatva/contracts';
import type { Request, Response } from 'express';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { ProjectContextService } from './project-context.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });

/** INT-01: `GET /home-projects/:id/context`, behind `features.plan_studio` as the project read is. */
@Controller('home-projects')
@WebSession()
export class ProjectContextController {
  constructor(private readonly context: ProjectContextService) {}

  @Get(':id/context')
  @Access({ realm: 'app', auth: 'session', states: ['active', 'suspended'], role: 'any' })
  @RateLimit({ id: 'L-CONTEXT', limit: 60, windowS: 60, key: 'user' })
  async read(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Query(new ZodPipe(ProjectContextQuery)) query: ProjectContextQuery,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ProjectContext | undefined> {
    const body = await this.context.read(actor, id, query.for);
    // The time of the read is not a change.
    const { generated_at: _at, ...facts } = body;
    const etag = `"${createHash('sha256').update(JSON.stringify(facts)).digest('base64url').slice(0, 27)}"`;
    res.setHeader('ETag', etag);
    // One member's own data: kept by their app only, and asked about every time.
    res.setHeader('Cache-Control', 'private, no-cache');
    if (req.get('if-none-match') === etag) {
      res.status(304);
      return undefined;
    }
    return body;
  }
}
