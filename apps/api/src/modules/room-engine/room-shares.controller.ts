import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  QuoteCheckBody,
  RoomSend,
  RoomSharePreviewQuery,
  type ConsultationCreated,
  type QuoteCheckResult,
  type RoomShareList,
  type RoomSharePreview,
  type SharedRooms,
} from '@tatva/contracts';
import type { Response } from 'express';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { RoomSharesService } from './room-shares.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const READ = {
  realm: 'app',
  auth: 'session',
  states: ['active', 'suspended'],
  role: 'any',
} as const;
const WRITE = { ...READ, states: ['active'] } as const;

/**
 * Sending one kept room to a professional and taking it back (404 while `lab_send_room` is
 * off), and a quotation read beside it (404 while `lab_quote_check` is off).
 */
@Controller()
@WebSession()
export class RoomSharesController {
  constructor(private readonly shares: RoomSharesService) {}

  /** What would be shared, all of it. Reading it shares nothing. */
  @Get('home-rooms/:id/share-preview')
  @Access(READ)
  @RateLimit({ id: 'L-ROOM-PREVIEW', limit: 60, windowS: 60, key: 'user' })
  @Header('Cache-Control', 'private, no-store')
  preview(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Query(new ZodPipe(RoomSharePreviewQuery)) q: RoomSharePreviewQuery,
  ): Promise<RoomSharePreview> {
    return this.shares.preview(actor, {
      room_id: id,
      version: q.version,
      with_price: q.price === 'yes',
      with_budget: q.budget === 'yes',
    });
  }

  @Post('home-rooms/:id/send')
  @Access({ ...WRITE, role: 'homeowner' })
  @RateLimit({ id: 'L-ROOM-SEND', limit: 20, windowS: 60, key: 'user' })
  async send(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(RoomSend)) body: RoomSend,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ConsultationCreated> {
    const result = await this.shares.send(actor, id, body, key);
    res.status(result.status);
    if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
    return result.body;
  }

  @Get('home-rooms/:id/shares')
  @Access(READ)
  @RateLimit({ id: 'L-ROOMS-READ', limit: 120, windowS: 60, key: 'user' })
  @Header('Cache-Control', 'private, no-store')
  list(@CurrentUser() actor: UserActor, @Param('id', uuid) id: string): Promise<RoomShareList> {
    return this.shares.list(actor, id);
  }

  /** Taking back is never refused for a suspended account. */
  @Post('room-shares/:id/withdraw')
  @HttpCode(204)
  @Access(READ)
  @RateLimit({ id: 'L-ROOM-SEND', limit: 20, windowS: 60, key: 'user' })
  withdraw(@CurrentUser() actor: UserActor, @Param('id', uuid) id: string): Promise<void> {
    return this.shares.withdraw(actor, id);
  }

  @Get('conversations/:id/rooms')
  @Access(READ)
  @RateLimit({ id: 'L-ROOMS-READ', limit: 120, windowS: 60, key: 'user' })
  @Header('Cache-Control', 'private, no-store')
  inConversation(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
  ): Promise<SharedRooms> {
    return this.shares.inConversation(actor, id);
  }

  /** The quotation is read and not kept. */
  @Post('home-rooms/:id/quotation-check')
  @HttpCode(200)
  @Access(READ)
  @RateLimit({ id: 'L-QUOTE-CHECK', limit: 20, windowS: 60, key: 'user' })
  @Header('Cache-Control', 'private, no-store')
  quotation(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(QuoteCheckBody)) body: QuoteCheckBody,
  ): Promise<QuoteCheckResult> {
    return this.shares.quotation(actor, id, body);
  }
}
