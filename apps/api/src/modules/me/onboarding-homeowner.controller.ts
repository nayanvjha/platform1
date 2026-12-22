import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import {
  OnboardingHomeownerRequest,
  type OnboardingHomeownerResult,
  type OnboardingHomeownerState,
} from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { OnboardingHomeownerService } from './onboarding-homeowner.service';

/** UX-05: the homeowner's intent and first project. 404 while `mvx_onboarding_intent` is off. */
@Controller('me/onboarding/homeowner')
export class OnboardingHomeownerController {
  constructor(private readonly onboarding: OnboardingHomeownerService) {}

  @Get()
  @Access({ realm: 'app', auth: 'session', states: ['active'], role: 'any' })
  @WebSession()
  state(@CurrentUser() actor: UserActor): Promise<OnboardingHomeownerState> {
    return this.onboarding.state(actor.userId);
  }

  /** Safe to send again: the same answers give the same one project. */
  @Post()
  @HttpCode(200)
  @Access({ realm: 'app', auth: 'session', states: ['active'], role: 'any' })
  @RateLimit({ id: 'L-43', limit: 10, windowS: 60, key: 'user' })
  @WebSession()
  complete(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(OnboardingHomeownerRequest)) body: OnboardingHomeownerRequest,
  ): Promise<OnboardingHomeownerResult> {
    return this.onboarding.complete(actor.userId, body);
  }
}
