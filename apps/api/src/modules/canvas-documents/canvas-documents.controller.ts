import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  CanvasCandidateSource,
  CanvasDocumentCreate,
  CanvasDocumentPatch,
  CanvasImport,
  CanvasFileVariant,
  CanvasImportRoom,
  CanvasImportSearch,
  CanvasImportTab,
  CanvasOpBatch,
  CanvasPasteBody,
  MoodboardFromBoard,
  MoodboardListInclude,
  type CanvasFocus,
  type MoodboardNotesSummary,
  MoodboardVariantBody,
  type MoodboardProductList,
  type MoodboardFromBoardResult,
  type MoodboardList,
  type MoodboardPalette,
  type CanvasImportList,
  type CanvasDocument,
  type CanvasDocumentFull,
  type CanvasDocumentList,
  type CanvasOpResult,
  type CanvasPasteResult,
  type RoomType,
} from '@tatva/contracts';
import type { Response } from 'express';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { MEMBER_READ, MEMBER_WRITE } from '../../common/access/policies';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { BoardConvertService } from './board-convert.service';
import { CanvasDocumentsService } from './canvas-documents.service';
import { CanvasNotesService } from './canvas-notes.service';
import { CanvasPaletteService } from './canvas-palette.service';
import { CanvasProductsService } from './canvas-products.service';
import { CanvasPasteService } from './canvas-paste.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
/** Targets set at build: reads 240, op batches 120 (one about every second while editing), others 30 a minute. */
const L_READ = { id: 'canvas.doc.read', limit: 240, windowS: 60, key: 'user' } as const;
const L_CREATE = { id: 'canvas.doc.create', limit: 30, windowS: 60, key: 'user' } as const;
const L_WRITE = { id: 'canvas.doc.write', limit: 30, windowS: 60, key: 'user' } as const;
const L_OPS = { id: 'canvas.ops', limit: 120, windowS: 60, key: 'user' } as const;
const L_IMPORT = { id: 'canvas.import', limit: 60, windowS: 60, key: 'user' } as const;
/** G-14: a board can show a few hundred pictures; 1200 reads a minute (a target). */
const L_FILE = { id: 'canvas.file', limit: 1200, windowS: 60, key: 'user' } as const;
/** MB-05: palette reads, 60 an hour (the prompt's target). */
const L_PALETTE = { id: 'canvas.palette', limit: 60, windowS: 3600, key: 'user' } as const;

/**
 * G-13 (API_PLAN section 5): Creative Canvas documents, beside the unrelated `GET /canvas/feed`
 * (CanvasModule, unchanged). Member routes with the web session; the role on the document comes from
 * `projectAccess` (view to read, edit to write, owner to delete).
 */
@Controller('canvas/documents')
@WebSession()
export class CanvasDocumentsController {
  constructor(
    private readonly docs: CanvasDocumentsService,
    private readonly pastes: CanvasPasteService,
    private readonly notes: CanvasNotesService,
    private readonly products: CanvasProductsService,
    private readonly boards: BoardConvertService,
    private readonly palettes: CanvasPaletteService,
  ) {}

  /** MB-01: `include=boards` adds `board_stubs` (with `mvx_moodboard_entry` on); without it, unchanged. */
  @Get()
  @Access(MEMBER_READ)
  @RateLimit(L_READ)
  list(
    @CurrentUser() actor: UserActor,
    @Query('include', new ZodPipe(MoodboardListInclude)) include: MoodboardListInclude,
  ): Promise<CanvasDocumentList | MoodboardList> {
    return include === 'boards' ? this.boards.listWithBoards(actor) : this.docs.list(actor);
  }

  /** MB-01: the caller's board as its moodboard, made once (a retry answers the same document). */
  @Post('from-board')
  @Access(MEMBER_WRITE)
  @RateLimit(L_CREATE)
  @HttpCode(200)
  fromBoard(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(MoodboardFromBoard)) body: MoodboardFromBoard,
  ): Promise<MoodboardFromBoardResult> {
    return this.boards.fromBoard(actor, body.board_id);
  }

  @Post()
  @Access(MEMBER_WRITE)
  @RateLimit(L_CREATE)
  async create(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(CanvasDocumentCreate)) body: CanvasDocumentCreate,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<CanvasDocument> {
    const r = await this.docs.create(actor, body, key);
    res.status(r.status);
    if (r.replayed) res.setHeader('Idempotent-Replayed', 'true');
    return r.body;
  }

  @Get(':id')
  @Access(MEMBER_READ)
  @RateLimit(L_READ)
  get(@CurrentUser() actor: UserActor, @Param('id', uuid) id: string): Promise<CanvasDocumentFull> {
    return this.docs.get(actor, id);
  }

  @Patch(':id')
  @Access(MEMBER_WRITE)
  @RateLimit(L_WRITE)
  rename(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(CanvasDocumentPatch)) body: CanvasDocumentPatch,
  ): Promise<CanvasDocument> {
    return this.docs.patch(actor, id, body);
  }

  @Delete(':id')
  @Access(MEMBER_WRITE)
  @RateLimit(L_WRITE)
  @HttpCode(204)
  async remove(@CurrentUser() actor: UserActor, @Param('id', uuid) id: string): Promise<void> {
    await this.docs.remove(actor, id);
  }

  @Post(':id/ops')
  @Access(MEMBER_WRITE)
  @RateLimit(L_OPS)
  @HttpCode(200)
  ops(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(CanvasOpBatch)) body: CanvasOpBatch,
  ): Promise<CanvasOpResult> {
    return this.docs.applyBatch(actor, id, body);
  }

  @Post(':id/import')
  @Access(MEMBER_WRITE)
  @RateLimit(L_IMPORT)
  @HttpCode(201)
  importInto(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(CanvasImport)) body: CanvasImport,
    @Headers('idempotency-key') key: string | undefined,
  ): Promise<CanvasOpResult> {
    return this.docs.importInto(actor, id, body, key);
  }

  /** SMC-04: items copied from another canvas; every picture's rights are checked again. */
  @Post(':id/paste')
  @Access(MEMBER_WRITE)
  @RateLimit(L_IMPORT)
  @HttpCode(200)
  paste(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(CanvasPasteBody)) body: CanvasPasteBody,
  ): Promise<CanvasPasteResult> {
    return this.pastes.paste(actor, id, body);
  }

  /** MB-07: sticky notes and open comments as lines in reading order, for the professional. */
  @Get(':id/notes-summary')
  @Access(MEMBER_READ)
  notesSummary(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
  ): Promise<MoodboardNotesSummary> {
    return this.notes.summary(actor, id);
  }

  /** MB-05: up to five colours of one picture on the moodboard, measured by code. */
  @Post(':id/elements/:elementId/palette')
  @Access(MEMBER_WRITE)
  @RateLimit(L_PALETTE)
  @HttpCode(200)
  palette(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('elementId', uuid) elementId: string,
  ): Promise<MoodboardPalette> {
    return this.palettes.extract(actor, id, elementId);
  }

  /** MB-06: the real products on a moodboard, with honest size and status labels; no price. */
  @Get(':id/products')
  @Access(MEMBER_READ)
  listProducts(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
  ): Promise<MoodboardProductList> {
    return this.products.list(actor, id);
  }

  /** MB-06: choose another size variant of a product element, as one change. */
  @Post(':id/elements/:elementId/variant')
  @Access(MEMBER_WRITE)
  @RateLimit(L_OPS)
  @HttpCode(200)
  setVariant(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('elementId', uuid) elementId: string,
    @Body(new ZodPipe(MoodboardVariantBody)) body: MoodboardVariantBody,
  ): Promise<CanvasOpResult> {
    return this.products.setVariant(actor, id, elementId, body);
  }

  /** SMC-04: where a picture's detail is, for a suggested crop. */
  @Get(':id/files/:fileId/focus')
  @Access(MEMBER_READ)
  @RateLimit(L_READ)
  focus(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('fileId', uuid) fileId: string,
  ): Promise<CanvasFocus> {
    return this.pastes.focus(actor, id, fileId);
  }

  /** G-14: one tab of the import panel (uploads and project assets with the canvas; the rest with the interior tools). */
  @Get(':id/import-candidates')
  @Access(MEMBER_READ)
  @RateLimit(L_READ)
  candidates(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Query('tab', new ZodPipe(CanvasImportTab)) tab: CanvasImportTab,
    @Query('q', new ZodPipe(CanvasImportSearch)) q: string | undefined,
    @Query('room', new ZodPipe(CanvasImportRoom)) room: RoomType | undefined,
  ): Promise<CanvasImportList> {
    return this.docs.importCandidates(actor, id, tab, q, room);
  }

  /** MB-03: the small picture of one candidate, under the rights an import of it would need. */
  @Get(':id/import-candidates/:source/:itemId/thumb')
  @Access(MEMBER_READ)
  @RateLimit(L_FILE)
  async candidateThumb(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('source', new ZodPipe(CanvasCandidateSource)) source: CanvasCandidateSource,
    @Param('itemId', uuid) itemId: string,
    @Res() res: Response,
  ): Promise<void> {
    const url = await this.docs.candidateThumb(actor, id, source, itemId);
    res.setHeader('Cache-Control', 'private, no-store');
    res.redirect(302, url);
  }

  /** G-14: a picture on the document, for any viewer; rights re-checked on every read (302 to a short link). */
  @Get(':id/files/:fileId')
  @Access(MEMBER_READ)
  @RateLimit(L_FILE)
  async file(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('fileId', uuid) fileId: string,
    @Query('variant', new ZodPipe(CanvasFileVariant)) variant: CanvasFileVariant,
    @Res() res: Response,
  ): Promise<void> {
    const url = await this.docs.fileUrl(actor, id, fileId, variant);
    res.setHeader('Cache-Control', 'private, no-store');
    res.redirect(302, url);
  }
}
