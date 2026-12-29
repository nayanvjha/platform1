import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import {
  VISUAL_SEARCH_PER_MINUTE,
  VisualSearchRequest,
  type VisualSearchResult,
  type VisualSearchStatus,
} from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';

import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { VisualSearchService } from './visual-search.service';

/** FR-7: 6 a minute per member (the daily 40 is counted in the service). */
const L_VISUAL = {
  id: 'L-VISUAL',
  limit: VISUAL_SEARCH_PER_MINUTE,
  windowS: 60,
  key: 'user',
  limitSetting: 'visual_searches_per_minute',
} as const;

/** PT-07 "Find this look": signed-in members only (FR-7: guests cannot use it); 404 while off. */
@Controller('ideas')
export class VisualSearchController {
  constructor(private readonly visual: VisualSearchService) {}

  @Get('visual-search')
  @WebSession()
  @Access({ realm: 'app', auth: 'session', states: ['active'], role: 'any' })
  status(@CurrentUser() actor: UserActor): Promise<VisualSearchStatus> {
    return this.visual.status(actor);
  }

  @Post('visual-search')
  @WebSession()
  @HttpCode(200)
  @Access({ realm: 'app', auth: 'session', states: ['active'], role: 'any' })
  @RateLimit(L_VISUAL)
  search(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(VisualSearchRequest)) body: VisualSearchRequest,
  ): Promise<VisualSearchResult> {
    return this.visual.search(actor, body);
  }
}
