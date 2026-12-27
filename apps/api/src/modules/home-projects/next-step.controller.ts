import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  DismissHomeNextStep,
  type HomeNextStepResponse,
  type ProjectCardList,
} from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { NextStepService } from './next-step.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const READ = {
  realm: 'app',
  auth: 'session',
  states: ['active', 'suspended'],
  role: 'any',
} as const;
const WRITE = { realm: 'app', auth: 'session', states: ['active'], role: 'any' } as const;
/** UX-04 section 11: 30 requests a minute per member. */
const L_NEXT_STEP = { id: 'L-NEXT-STEP', limit: 30, windowS: 60, key: 'user' } as const;

/** UX-04: the Home next step for a project. Behind `features.mvx_home_next_step`. */
@Controller('home-projects')
@WebSession()
export class NextStepController {
  constructor(private readonly nextStep: NextStepService) {}

  @Get(':id/next-step')
  @Access(READ)
  @RateLimit(L_NEXT_STEP)
  @Header('Cache-Control', 'private, max-age=30')
  read(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
  ): Promise<HomeNextStepResponse> {
    return this.nextStep.read(actor, id);
  }

  @Post(':id/next-step/dismiss')
  @HttpCode(200)
  @Access(WRITE)
  @RateLimit(L_NEXT_STEP)
  dismiss(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(DismissHomeNextStep)) body: DismissHomeNextStep,
  ): Promise<HomeNextStepResponse> {
    return this.nextStep.dismiss(actor, id, body);
  }
}

/** Read with the project list, so as often as that list is. */
const L_CARDS = { id: 'L-PROJECT-CARDS', limit: 60, windowS: 60, key: 'user' } as const;

/** UX-07 section 6: the rooms and the next step on each project card, beside `GET /me/projects`. */
@Controller('me/project-cards')
@WebSession()
export class ProjectCardsController {
  constructor(private readonly nextStep: NextStepService) {}

  @Get()
  @Access(READ)
  @RateLimit(L_CARDS)
  cards(@CurrentUser() actor: UserActor): Promise<ProjectCardList> {
    return this.nextStep.cards(actor);
  }
}
