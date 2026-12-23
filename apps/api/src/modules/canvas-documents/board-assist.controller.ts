import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  MoodboardAssistApplyBody,
  MoodboardAssistBody,
  type CanvasOpResult,
  type MoodboardAssistLatest,
  type MoodboardAssistPreview,
  type MoodboardAssistStarted,
  type MoodboardAssistState,
} from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { MEMBER_READ, MEMBER_WRITE } from '../../common/access/policies';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { BoardAssistService } from './board-assist.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
/** A run is one model turn: 10 a minute here; the usage limits are the gateway's (5 a day, a target). */
const L_START = { id: 'canvas.assist.start', limit: 10, windowS: 60, key: 'user' } as const;
const L_READ = { id: 'canvas.assist.read', limit: 120, windowS: 60, key: 'user' } as const;

/** MB-08: "Suggest with Tatva AI" on a moodboard. */
@Controller('canvas/documents')
@WebSession()
export class BoardAssistController {
  constructor(private readonly assist: BoardAssistService) {}

  @Post(':id/assist')
  @Access(MEMBER_WRITE)
  @RateLimit(L_START)
  @HttpCode(202)
  start(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(MoodboardAssistBody)) body: MoodboardAssistBody,
  ): Promise<MoodboardAssistStarted> {
    return this.assist.start(actor, id, body);
  }

  /** The last run, so opening the sheet again shows it without using anything. */
  @Get(':id/assist')
  @Access(MEMBER_READ)
  @RateLimit(L_READ)
  latest(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
  ): Promise<MoodboardAssistLatest> {
    return this.assist.latest(actor, id);
  }

  @Get(':id/assist/:runId/preview/:direction')
  @Access(MEMBER_READ)
  @RateLimit(L_READ)
  preview(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('runId', uuid) runId: string,
    @Param('direction', new ParseIntPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') }))
    direction: number,
  ): Promise<MoodboardAssistPreview> {
    return this.assist.preview(actor, id, runId, direction);
  }

  @Get(':id/assist/:runId')
  @Access(MEMBER_READ)
  @RateLimit(L_READ)
  state(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('runId', uuid) runId: string,
  ): Promise<MoodboardAssistState> {
    return this.assist.get(actor, id, runId);
  }

  @Post(':id/assist/:runId/apply')
  @Access(MEMBER_WRITE)
  @RateLimit(L_READ)
  @HttpCode(200)
  apply(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('runId', uuid) runId: string,
    @Body(new ZodPipe(MoodboardAssistApplyBody)) body: MoodboardAssistApplyBody,
  ): Promise<CanvasOpResult> {
    return this.assist.apply(actor, id, runId, body);
  }
}
