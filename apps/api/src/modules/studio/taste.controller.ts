import { Body, Controller, Delete, Get, Put } from '@nestjs/common';
import { PutTaste, type TasteView } from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { TasteService } from './taste.service';

const TASTE_READ = {
  realm: 'app',
  auth: 'session',
  states: ['active', 'suspended'],
  role: 'any',
} as const;
const TASTE_WRITE = { realm: 'app', auth: 'session', states: ['active'], role: 'any' } as const;

/** PT-01 section 8: 20 writes per hour per member (a put or a reset). */
const L_TASTE = { id: 'L-TASTE', limit: 20, windowS: 3600, key: 'user' } as const;

/**
 * PT-01 (TATVA-MVP-EXPERIENCE): the member's taste, on routes beside `/studio/preferences` so the
 * strict "Real projects only" body that installed apps parse never changes. Homeowners and
 * professionals alike (FR-5). 404 while `features.mvx_taste_onboarding` is off.
 */
@Controller('studio/preferences/taste')
export class TasteController {
  constructor(private readonly taste: TasteService) {}

  @Get()
  @Access(TASTE_READ)
  // UX-05: the web welcome asks interests too.
  @WebSession()
  get(@CurrentUser() actor: UserActor): Promise<TasteView> {
    return this.taste.get(actor.userId);
  }

  @Put()
  @Access(TASTE_WRITE)
  @WebSession()
  @RateLimit(L_TASTE)
  put(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(PutTaste)) body: PutTaste,
  ): Promise<TasteView> {
    return this.taste.put(actor.userId, body);
  }

  /** FR-4 "Reset my taste": a hard delete of the picks and the discovery preferences. */
  @Delete()
  @Access(TASTE_WRITE)
  // The website's Your taste page resets too.
  @WebSession()
  @RateLimit(L_TASTE)
  reset(@CurrentUser() actor: UserActor): Promise<TasteView> {
    return this.taste.reset(actor.userId);
  }
}
