import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  SavedSearchCreate,
  SavedSearchListQuery,
  type SavedSearch,
  type SavedSearchList,
} from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { MEMBER_READ, MEMBER_WRITE } from '../../common/access/policies';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { SavedSearchesService } from './saved-searches.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const L_READ = { id: 'me.saved-searches.read', limit: 60, windowS: 60, key: 'user' } as const;
const L_WRITE = { id: 'me.saved-searches.write', limit: 30, windowS: 60, key: 'user' } as const;

/** HZ-06: a member's saved directory searches. 404 while `mvx_saved_searches` is off. */
@Controller('me/saved-searches')
@WebSession()
export class SavedSearchesController {
  constructor(private readonly searches: SavedSearchesService) {}

  @Get()
  @Access(MEMBER_READ)
  @RateLimit(L_READ)
  list(
    @CurrentUser() actor: UserActor,
    @Query(new ZodPipe(SavedSearchListQuery)) query: SavedSearchListQuery,
  ): Promise<SavedSearchList> {
    return this.searches.list(actor, query.include === 'project');
  }

  @Post()
  @Access(MEMBER_WRITE)
  @RateLimit(L_WRITE)
  create(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(SavedSearchCreate)) body: SavedSearchCreate,
  ): Promise<SavedSearch> {
    return this.searches.create(actor, body);
  }

  @Delete(':id')
  @HttpCode(204)
  @Access(MEMBER_WRITE)
  @RateLimit(L_WRITE)
  async remove(@CurrentUser() actor: UserActor, @Param('id', uuid) id: string): Promise<void> {
    await this.searches.remove(actor, id);
  }
}
