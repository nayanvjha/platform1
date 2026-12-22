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
import { RequestAppeal, type AppealRequested, type MemberRemovalList } from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { AppealsService } from './appeals.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });

/**
 * PT-10 part 3 (FR-7). Both routes answer 404 while `features.mvx_moderation_appeals` is off, before
 * the body is read. LEGAL GATE: never on in production before counsel signs (CQ-05, CQ-07).
 */
@Controller('me/removals')
export class AppealsController {
  constructor(
    private readonly appeals: AppealsService,
    private readonly flags: FeatureFlagsService,
  ) {}

  @Get()
  @Access({ realm: 'app', auth: 'session', states: ['active', 'suspended'], role: 'any' })
  @WebSession()
  @Header('Cache-Control', 'no-store')
  async list(@CurrentUser() actor: UserActor): Promise<MemberRemovalList> {
    await this.flags.assertOn('mvx_moderation_appeals');
    return this.appeals.list(actor.userId);
  }

  @Post(':id/appeal')
  @HttpCode(200)
  @Access({ realm: 'app', auth: 'session', states: ['active', 'suspended'], role: 'any' })
  @WebSession()
  async appeal(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body() raw: unknown,
  ): Promise<AppealRequested> {
    await this.flags.assertOn('mvx_moderation_appeals');
    return this.appeals.request(actor.userId, id, new ZodPipe(RequestAppeal).transform(raw));
  }
}
