import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { BoardsSearchBody, type BoardsSearchResult } from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { BoardsSearchService } from './boards-search.service';

/** PT-06 FR-8: search over the member's boards. 404 while `mvx_search_v2` or boards are off. */
@Controller('boards')
export class BoardsSearchController {
  constructor(private readonly boards: BoardsSearchService) {}

  /** A read: the text travels in the body so it never reaches an address or a log (MVP-D-077). */
  @Post('search')
  @HttpCode(200)
  @WebSession()
  @Access({ realm: 'app', auth: 'session', states: ['active', 'suspended'], role: 'any' })
  search(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(BoardsSearchBody)) body: BoardsSearchBody,
  ): Promise<BoardsSearchResult> {
    return this.boards.search(actor, body);
  }
}
