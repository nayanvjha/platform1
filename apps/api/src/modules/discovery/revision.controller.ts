import { Controller, Get, Header } from '@nestjs/common';
import type { DiscoveryRevision } from '@tatva/contracts';
import { Access } from '../../common/access/access.decorator';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { DiscoveryRevisionService } from './revision.service';

/**
 * L-42: an open marketplace screen asks every 3 seconds (20 a minute). A signed-in phone has its own
 * allowance. Guests share their address's, and mobile networks put many phones behind one address,
 * so it allows about 150 of them. The answer is one shared value, so a busy address costs the
 * database nothing extra.
 */
const L42 = { id: 'L-42', limit: 3_000, windowS: 60, key: 'user' } as const;

/** Its own path: under `/professionals`, `:slug` would answer it. */
@Controller('discovery')
export class DiscoveryRevisionController {
  constructor(private readonly revisions: DiscoveryRevisionService) {}

  @Get('revision')
  @Access({ realm: 'app', auth: 'optional' })
  @RateLimit(L42)
  @Header('Cache-Control', 'no-store')
  async revision(): Promise<DiscoveryRevision> {
    return { revision: await this.revisions.current() };
  }
}
