import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  CanvasFileVariant,
  CanvasSlotFill,
  CanvasTemplateApply,
  CanvasTemplateQuery,
  type CanvasDocument,
  type CanvasSlotFillResult,
  type CanvasTemplateFull,
  type CanvasTemplateList,
} from '@tatva/contracts';
import type { Response } from 'express';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { MEMBER_READ, MEMBER_WRITE } from '../../common/access/policies';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { CanvasTemplatesService } from './canvas-templates.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
/** Targets set at build, as the canvas documents: reads 240, pictures 1200, writes 30 a minute. */
const L_READ = { id: 'canvas.template.read', limit: 240, windowS: 60, key: 'user' } as const;
const L_FILE = { id: 'canvas.template.file', limit: 1200, windowS: 60, key: 'user' } as const;
const L_WRITE = { id: 'canvas.template.write', limit: 30, windowS: 60, key: 'user' } as const;

/** SMC-02: the member routes for board templates. 404 FEATURE_OFF while `smc_templates` is off. */
@Controller('canvas')
@WebSession()
export class CanvasTemplatesController {
  constructor(private readonly templates: CanvasTemplatesService) {}

  @Get('templates')
  @Access(MEMBER_READ)
  @RateLimit(L_READ)
  list(
    @CurrentUser() actor: UserActor,
    @Query(new ZodPipe(CanvasTemplateQuery)) query: CanvasTemplateQuery,
  ): Promise<CanvasTemplateList> {
    return this.templates.list(actor, query);
  }

  @Get('templates/:id')
  @Access(MEMBER_READ)
  @RateLimit(L_READ)
  get(@Param('id', uuid) id: string): Promise<CanvasTemplateFull> {
    return this.templates.get(id);
  }

  @Get('templates/:id/files/:fileId')
  @Access(MEMBER_READ)
  @RateLimit(L_FILE)
  async file(
    @Param('id', uuid) id: string,
    @Param('fileId', uuid) fileId: string,
    @Query('variant', new ZodPipe(CanvasFileVariant)) variant: CanvasFileVariant,
    @Res() res: Response,
  ): Promise<void> {
    const url = await this.templates.fileUrl(id, fileId, variant);
    res.setHeader('Cache-Control', 'private, no-store');
    res.redirect(302, url);
  }

  @Post('templates/:id/apply')
  @Access(MEMBER_WRITE)
  @RateLimit(L_WRITE)
  async apply(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(CanvasTemplateApply)) body: CanvasTemplateApply,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<CanvasDocument> {
    const r = await this.templates.apply(actor, id, body, key);
    res.status(r.status);
    if (r.replayed) res.setHeader('Idempotent-Replayed', 'true');
    return r.body;
  }

  @Post('documents/:id/fill-from-board')
  @Access(MEMBER_WRITE)
  @RateLimit(L_WRITE)
  @HttpCode(200)
  fill(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(CanvasSlotFill)) body: CanvasSlotFill,
  ): Promise<CanvasSlotFillResult> {
    return this.templates.fill(actor, id, body);
  }
}
