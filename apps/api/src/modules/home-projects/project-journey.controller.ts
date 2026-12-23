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
  JourneyStageKey,
  ResolvePanelConflict,
  type BrainPanel,
  type ProjectJourney,
} from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { BrainPanelService } from './brain-panel.service';
import { ProjectJourneyService } from './project-journey.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const stage = (key: string): JourneyStageKey => {
  const k = JourneyStageKey.safeParse(key);
  if (!k.success) throw new ApiError('NOT_FOUND');
  return k.data;
};
const READ = {
  realm: 'app',
  auth: 'session',
  states: ['active', 'suspended'],
  role: 'any',
} as const;
const WRITE = { realm: 'app', auth: 'session', states: ['active'], role: 'any' } as const;
const L_JOURNEY = { id: 'L-JOURNEY', limit: 60, windowS: 60, key: 'user' } as const;
const L_JOURNEY_WRITE = { id: 'L-JOURNEY-WRITE', limit: 30, windowS: 60, key: 'user' } as const;

/** INT-07: where a project has got to, and what it knows. Behind `features.mvx_brain_panel`. */
@Controller('home-projects')
@WebSession()
export class ProjectJourneyController {
  constructor(
    private readonly journey: ProjectJourneyService,
    private readonly panel: BrainPanelService,
  ) {}

  @Get(':id/journey')
  @Access(READ)
  @RateLimit(L_JOURNEY)
  @Header('Cache-Control', 'private, max-age=30')
  read(@CurrentUser() actor: UserActor, @Param('id', uuid) id: string): Promise<ProjectJourney> {
    return this.journey.read(actor, id);
  }

  @Post(':id/journey/stages/:key/skip')
  @HttpCode(200)
  @Access(WRITE)
  @RateLimit(L_JOURNEY_WRITE)
  skip(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('key') key: string,
  ): Promise<ProjectJourney> {
    return this.journey.skip(actor, id, stage(key));
  }

  @Post(':id/journey/stages/:key/unskip')
  @HttpCode(200)
  @Access(WRITE)
  @RateLimit(L_JOURNEY_WRITE)
  unskip(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('key') key: string,
  ): Promise<ProjectJourney> {
    return this.journey.unskip(actor, id, stage(key));
  }

  @Get(':id/brain-panel')
  @Access(READ)
  @RateLimit(L_JOURNEY)
  @Header('Cache-Control', 'private, max-age=30')
  brainPanel(@CurrentUser() actor: UserActor, @Param('id', uuid) id: string): Promise<BrainPanel> {
    return this.panel.read(actor, id);
  }

  @Post(':id/brain-panel/resolve')
  @HttpCode(200)
  @Access(WRITE)
  @RateLimit(L_JOURNEY_WRITE)
  resolve(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(ResolvePanelConflict)) body: ResolvePanelConflict,
  ): Promise<BrainPanel> {
    return this.panel.resolve(actor, id, body);
  }
}
