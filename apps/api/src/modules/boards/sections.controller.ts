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
} from '@nestjs/common';
import {
  BoardItemsMove,
  BoardSearchBody,
  BoardSectionCreate,
  BoardSectionPatch,
  FileItemInRoom,
  SectionSuggestionQuery,
  type BoardFacets,
  type FiledItem,
  type SectionSuggestion,
  type BoardSearchResult,
  type BoardSections,
} from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { BoardSectionsService } from './sections.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const boardUuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('BOARD_NOT_FOUND') });
const READ = {
  realm: 'app',
  auth: 'session',
  states: ['active', 'suspended'],
  role: 'any',
} as const;
const WRITE = { realm: 'app', auth: 'session', states: ['active'], role: 'any' } as const;
/** L-32: the same bucket as every other board write. */
const L32 = {
  id: 'L-32',
  limit: 60,
  windowS: 60,
  key: 'user',
  limitSetting: 'boards_write_per_min',
} as const;

/**
 * SMC-01: sections of a board and search inside it. 404 while `smc_board_sections` is off. PT-05: a
 * collaborator reads the sections and an editor manages them, while `mvx_board_collab` is on. The
 * website's save sheet and board page (PT-04, PT-05) call these with the web session cookie.
 */
@Controller('boards/:id')
@WebSession()
export class BoardSectionsController {
  constructor(private readonly sections: BoardSectionsService) {}

  @Get('sections')
  @Access(READ)
  list(
    @CurrentUser() actor: UserActor,
    @Param('id', boardUuid) id: string,
  ): Promise<BoardSections> {
    return this.sections.list(actor, id);
  }

  @Post('sections')
  @HttpCode(200)
  @Access(WRITE)
  @RateLimit(L32)
  create(
    @CurrentUser() actor: UserActor,
    @Param('id', boardUuid) id: string,
    @Body(new ZodPipe(BoardSectionCreate)) body: BoardSectionCreate,
  ): Promise<BoardSections> {
    return this.sections.create(actor, id, body);
  }

  @Post('sections/from-rooms')
  @HttpCode(200)
  @Access(WRITE)
  @RateLimit(L32)
  fromRooms(
    @CurrentUser() actor: UserActor,
    @Param('id', boardUuid) id: string,
  ): Promise<BoardSections> {
    return this.sections.fromRooms(actor, id);
  }

  @Patch('sections/:sectionId')
  @Access(WRITE)
  @RateLimit(L32)
  update(
    @CurrentUser() actor: UserActor,
    @Param('id', boardUuid) id: string,
    @Param('sectionId', uuid) sectionId: string,
    @Body(new ZodPipe(BoardSectionPatch)) body: BoardSectionPatch,
  ): Promise<BoardSections> {
    return this.sections.update(actor, id, sectionId, body);
  }

  @Delete('sections/:sectionId')
  @Access(WRITE)
  @RateLimit(L32)
  remove(
    @CurrentUser() actor: UserActor,
    @Param('id', boardUuid) id: string,
    @Param('sectionId', uuid) sectionId: string,
  ): Promise<BoardSections> {
    return this.sections.remove(actor, id, sectionId);
  }

  /** PT-04: the section a saved idea would go into, from its room (404 while off). */
  @Get('sections/suggest')
  @Access(READ)
  suggest(
    @CurrentUser() actor: UserActor,
    @Param('id', boardUuid) id: string,
    @Query(new ZodPipe(SectionSuggestionQuery)) query: SectionSuggestionQuery,
  ): Promise<SectionSuggestion> {
    return this.sections.suggestFor(actor, id, query.room_type);
  }

  /** PT-04: files one item in the room's section, making it first when needed (404 while off). */
  @Post('sections/file-item')
  @HttpCode(200)
  @Access(WRITE)
  @RateLimit(L32)
  fileItem(
    @CurrentUser() actor: UserActor,
    @Param('id', boardUuid) id: string,
    @Body(new ZodPipe(FileItemInRoom)) body: FileItemInRoom,
  ): Promise<FiledItem> {
    return this.sections.fileInRoom(actor, id, body);
  }

  @Post('items/move')
  @HttpCode(200)
  @Access(WRITE)
  @RateLimit(L32)
  move(
    @CurrentUser() actor: UserActor,
    @Param('id', boardUuid) id: string,
    @Body(new ZodPipe(BoardItemsMove)) body: BoardItemsMove,
  ): Promise<BoardSections> {
    return this.sections.move(actor, id, body);
  }

  /** A read: the text travels in the body so it never reaches an address or a log (MVP-D-077). */
  @Post('search')
  @HttpCode(200)
  @Access(READ)
  search(
    @CurrentUser() actor: UserActor,
    @Param('id', boardUuid) id: string,
    @Body(new ZodPipe(BoardSearchBody)) body: BoardSearchBody,
  ): Promise<BoardSearchResult> {
    return this.sections.search(actor, id, body);
  }

  @Get('facets')
  @Access(READ)
  facets(
    @CurrentUser() actor: UserActor,
    @Param('id', boardUuid) id: string,
  ): Promise<BoardFacets> {
    return this.sections.facets(actor, id);
  }
}
