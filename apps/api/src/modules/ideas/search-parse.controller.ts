import { Body, Controller, HttpCode, Inject, Post, Req } from '@nestjs/common';
import { SearchParseBody, type SearchParseResult } from '@tatva/contracts';
import { Access } from '../../common/access/access.decorator';
import type { ActorRequest } from '../../common/access/access.guard';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { RateLimitService } from '../../common/rate-limit/rate-limit.service';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { ENV, type Env } from '../../config/env';
import { SettingsService } from '../settings/settings.service';
import { guestBucket } from './guest-bucket';
import { SearchParseService } from './search-parse.service';

/** SMC-10: 30 sentences a minute for a member (an estimate; `limits.rate` decides). */
const L_SEARCH_PARSE = {
  id: 'L-SEARCH-P',
  limit: 30,
  windowS: 60,
  key: 'user',
  limitSetting: 'search_parse_member_per_min',
} as const;

@Controller('search')
export class SearchParseController {
  private readonly forwardSecret: Buffer | null;

  constructor(
    @Inject(ENV) env: Env,
    private readonly parser: SearchParseService,
    private readonly settings: SettingsService,
    private readonly limiter: RateLimitService,
  ) {
    this.forwardSecret = env.WEB_FORWARD_SECRET
      ? Buffer.from(env.WEB_FORWARD_SECRET, 'base64')
      : null;
  }

  /** A sentence into filters. It travels only in this body (MVP-D-077); it is never logged. */
  @Post('parse')
  @HttpCode(200)
  @Access({ realm: 'app', auth: 'optional' })
  @RateLimit(L_SEARCH_PARSE)
  async parse(
    @Body(new ZodPipe(SearchParseBody)) body: SearchParseBody,
    @Req() req: ActorRequest,
  ): Promise<SearchParseResult> {
    if (req.actor?.kind !== 'user')
      await guestBucket(
        { settings: this.settings, limiter: this.limiter, forwardSecret: this.forwardSecret },
        req,
        'L-IDEAS-SG',
        'ideas_search_guest_per_min',
      );
    return this.parser.parse(req.actor, body);
  }
}
