import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { BoardsSearchBody, type BoardsSearchResult } from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { BoardsSearchService } from './boards-search.service';

/** The member's one search allowance, shared with `POST /ideas/search`. */
const L_IDEAS_SEARCH = {
  id: 'L-IDEAS-S',
  limit: 300,
  windowS: 60,
  key: 'user',
  limitSetting: 'ideas_search_member_per_min',
} as const;

/** PT-06 FR-8: search over the member's boards. 404 while `mvx_search_v2` or boards are off. */
@Controller('boards')
export class BoardsSearchController {
  constructor(private readonly boards: BoardsSearchService) {}

  /** A read: the text travels in the body so it never reaches an address or a log (MVP-D-077). */
  @Post('search')
  @HttpCode(200)
  @WebSession()
  @Access({ realm: 'app', auth: 'session', states: ['active', 'suspended'], role: 'any' })
  @RateLimit(L_IDEAS_SEARCH)
  search(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(BoardsSearchBody)) body: BoardsSearchBody,
  ): Promise<BoardsSearchResult> {
    return this.boards.search(actor, body);
  }
}
