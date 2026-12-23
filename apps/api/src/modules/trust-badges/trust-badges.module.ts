import { Global, Module } from '@nestjs/common';
import { TrustBadgesService } from './trust-badges.service';

/** HZ-11: one service behind the public, professional and staff badge routes. */
@Global()
@Module({ providers: [TrustBadgesService], exports: [TrustBadgesService] })
export class TrustBadgesModule {}
