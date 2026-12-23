import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import {
  CounterNotice,
  PublicRightsNotice,
  RIGHTS_NOTICE_RECEIVED_MESSAGE,
  type CounterNoticeSent,
  type MemberRightsCaseList,
  type RightsNoticeReceived,
} from '@tatva/contracts';
import type { Request, Response } from 'express';
import { Access, Public, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { clientIp } from '../../common/http/client-ip';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { ENV, type Env } from '../../config/env';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { RightsNoticesService } from './rights-notices.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });

/**
 * PT-10 part 2 (FR-5, FR-6, FR-10). Every route answers 404 while `features.mvx_rights_notice` is
 * off. LEGAL GATE: never on in production before counsel signs (CQ-05, CQ-07).
 */
@Controller()
export class RightsNoticesController {
  private readonly forwardSecret: Buffer | null;

  constructor(
    private readonly notices: RightsNoticesService,
    private readonly flags: FeatureFlagsService,
    @Inject(ENV) env: Env,
  ) {
    this.forwardSecret = env.WEB_FORWARD_SECRET
      ? Buffer.from(env.WEB_FORWARD_SECRET, 'base64')
      : null;
  }

  /** No sign-in; 5 an hour per IP (`limits.rate.rights_notices_per_ip_hour` when set). */
  @Post('public/rights-notices')
  @HttpCode(202)
  @Public()
  @RateLimit({
    id: 'L-PT10',
    limit: 5,
    windowS: 3_600,
    key: 'ip',
    limitSetting: 'rights_notices_per_ip_hour',
  })
  async submit(
    @Body() raw: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RightsNoticeReceived> {
    await this.flags.assertOn('mvx_rights_notice');
    // Honeypot: a filled field means a bot. The same reply as a real notice, and nothing stored.
    const trap = (raw as { website_url?: unknown } | null)?.website_url;
    if (typeof trap === 'string' && trap.trim() !== '') {
      res.status(202);
      return { status: 'received', message: RIGHTS_NOTICE_RECEIVED_MESSAGE };
    }
    const body = new ZodPipe(PublicRightsNotice).transform(raw);
    return this.notices.submit(body, clientIp(req, this.forwardSecret));
  }

  /** The open cases on the member's own content, for the counter-notice below. */
  @Get('me/rights-cases')
  @Access({ realm: 'app', auth: 'session', states: ['active', 'suspended'], role: 'any' })
  @WebSession()
  @Header('Cache-Control', 'no-store')
  async mine(@CurrentUser() actor: UserActor): Promise<MemberRightsCaseList> {
    await this.flags.assertOn('mvx_rights_notice');
    return this.notices.mine(actor.userId);
  }

  @Post('me/removals/:id/counter-notice')
  @HttpCode(200)
  @Access({ realm: 'app', auth: 'session', states: ['active', 'suspended'], role: 'any' })
  @WebSession()
  async counterNotice(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(CounterNotice)) body: CounterNotice,
  ): Promise<CounterNoticeSent> {
    await this.flags.assertOn('mvx_rights_notice');
    return this.notices.counterNotice(actor.userId, id, body);
  }
}
