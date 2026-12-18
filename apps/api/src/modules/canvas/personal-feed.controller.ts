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
import { SeeFewerBody, type FeedWhy, type SeeFewerResult } from '@tatva/contracts';
import { Access } from '../../common/access/access.decorator';
import { ApiError } from '../../common/errors/api-error';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { PersonalFeedService } from './personal-feed.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const READ = {
  realm: 'app',
  auth: 'session',
  states: ['active', 'suspended'],
  role: 'any',
} as const;
/** Active members only: a suspended member reads but never writes (MVP-D-080). */
const WRITE = { realm: 'app', auth: 'session', states: ['active'], role: 'any' } as const;

/** The Ideas feed's bucket for the Why read (300 per minute per member). */
const L_CANVAS = {
  id: 'L-CANVAS',
  limit: 300,
  windowS: 60,
  key: 'user',
  limitSetting: 'ideas_member_per_min',
} as const;
/** PT-02 section 11: "See fewer" and its undo, 60 per hour per member. */
const L_SEE_FEWER = { id: 'L-SEE-FEWER', limit: 60, windowS: 3600, key: 'user' } as const;

/**
 * PT-02 (TATVA-MVP-EXPERIENCE): "Why am I seeing this" and "See fewer like this". Signed-in members
 * only; every answer is about the member's own picks. 404 while `features.mvx_feed_personalise` is
 * off, and for a tile the member cannot see.
 */
@Controller()
export class PersonalFeedController {
  constructor(private readonly personal: PersonalFeedService) {}

  @Get('canvas/feed/why/:ideaId')
  @Access(READ)
  @RateLimit(L_CANVAS)
  why(@CurrentUser() actor: UserActor, @Param('ideaId', uuid) ideaId: string): Promise<FeedWhy> {
    return this.personal.why(actor.userId, ideaId);
  }

  @Post('ideas/:id/see-fewer')
  @Access(WRITE)
  @RateLimit(L_SEE_FEWER)
  @HttpCode(200)
  seeFewer(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(SeeFewerBody)) body: SeeFewerBody,
  ): Promise<SeeFewerResult> {
    return this.personal.seeFewer(actor.userId, id, body.reason);
  }

  @Delete('ideas/:id/see-fewer')
  @Access(WRITE)
  @RateLimit(L_SEE_FEWER)
  @HttpCode(204)
  async undo(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Query(new ZodPipe(SeeFewerBody)) query: SeeFewerBody,
  ): Promise<void> {
    await this.personal.undoSeeFewer(actor.userId, id, query.reason);
  }
}
