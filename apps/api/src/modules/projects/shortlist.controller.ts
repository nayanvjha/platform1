import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Put,
  Query,
} from '@nestjs/common';
import {
  ShortlistCompareQuery,
  ShortlistPut,
  type ShortlistCompare,
  type ShortlistFaces,
  type ShortlistList,
} from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { MEMBER_READ, MEMBER_WRITE } from '../../common/access/policies';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { ShortlistService } from './shortlist.service';

const projectUuid = new ParseUUIDPipe({
  exceptionFactory: () => new ApiError('PROJECT_NOT_FOUND'),
});
const proUuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const L_READ = { id: 'projects.shortlist.read', limit: 120, windowS: 60, key: 'user' } as const;
const L_WRITE = { id: 'projects.shortlist.write', limit: 60, windowS: 60, key: 'user' } as const;

/** HZ-08: a project's shortlist and the facts-only compare. 404 while `mvx_shortlist` is off. */
@Controller('home-projects/:id/shortlist')
@WebSession()
export class ShortlistController {
  constructor(private readonly shortlist: ShortlistService) {}

  @Get()
  @Access(MEMBER_READ)
  @RateLimit(L_READ)
  list(
    @CurrentUser() actor: UserActor,
    @Param('id', projectUuid) id: string,
  ): Promise<ShortlistList> {
    return this.shortlist.list(actor, id);
  }

  /** Section 6: the photo and rating beside each name. */
  @Get('faces')
  @Access(MEMBER_READ)
  @RateLimit(L_READ)
  faces(
    @CurrentUser() actor: UserActor,
    @Param('id', projectUuid) id: string,
  ): Promise<ShortlistFaces> {
    return this.shortlist.faces(actor, id);
  }

  // Declared before `:professionalId` so "compare" is never read as an id.
  @Get('compare')
  @Access(MEMBER_READ)
  @RateLimit(L_READ)
  compare(
    @CurrentUser() actor: UserActor,
    @Param('id', projectUuid) id: string,
    @Query(new ZodPipe(ShortlistCompareQuery)) q: ShortlistCompareQuery,
  ): Promise<ShortlistCompare> {
    return this.shortlist.compare(actor, id, q);
  }

  @Put(':professionalId')
  @Access(MEMBER_WRITE)
  @RateLimit(L_WRITE)
  put(
    @CurrentUser() actor: UserActor,
    @Param('id', projectUuid) id: string,
    @Param('professionalId', proUuid) professionalId: string,
    @Body(new ZodPipe(ShortlistPut)) body: ShortlistPut,
  ): Promise<ShortlistList> {
    return this.shortlist.put(actor, id, professionalId, body);
  }

  @Delete(':professionalId')
  @HttpCode(204)
  @Access(MEMBER_WRITE)
  @RateLimit(L_WRITE)
  remove(
    @CurrentUser() actor: UserActor,
    @Param('id', projectUuid) id: string,
    @Param('professionalId', proUuid) professionalId: string,
  ): Promise<void> {
    return this.shortlist.remove(actor, id, professionalId);
  }
}

/** HZ-08 FR-1: saved outside a project, the member's own. Behind the same switch. */
@Controller('me/saved-professionals')
@WebSession()
export class SavedProfessionalsController {
  constructor(private readonly shortlist: ShortlistService) {}

  @Get()
  @Access(MEMBER_READ)
  @RateLimit(L_READ)
  list(@CurrentUser() actor: UserActor): Promise<ShortlistList> {
    return this.shortlist.saved(actor);
  }

  @Get('faces')
  @Access(MEMBER_READ)
  @RateLimit(L_READ)
  faces(@CurrentUser() actor: UserActor): Promise<ShortlistFaces> {
    return this.shortlist.savedFaces(actor);
  }

  @Put(':professionalId')
  @Access(MEMBER_WRITE)
  @RateLimit(L_WRITE)
  save(
    @CurrentUser() actor: UserActor,
    @Param('professionalId', proUuid) professionalId: string,
  ): Promise<ShortlistList> {
    return this.shortlist.save(actor, professionalId);
  }

  @Delete(':professionalId')
  @HttpCode(204)
  @Access(MEMBER_WRITE)
  @RateLimit(L_WRITE)
  async unsave(
    @CurrentUser() actor: UserActor,
    @Param('professionalId', proUuid) professionalId: string,
  ): Promise<void> {
    await this.shortlist.unsave(actor, professionalId);
  }
}
