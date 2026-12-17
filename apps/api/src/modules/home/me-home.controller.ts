import { Controller, Get } from '@nestjs/common';
import type { MeHome, MeHomeMore } from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { MeHomeMoreService } from './me-home-more.service';
import { MeHomeService } from './me-home.service';

/** One focus of the Home tab is one read; 60 a minute is well above a person pulling to refresh. */
const L_HOME = { id: 'me.home', limit: 60, windowS: 60, key: 'user' } as const;

/**
 * R-05-home (015, 016, 017): the signed-in Home for both faces, web and phone. Read only. The face is
 * the session's active role; a member with both roles sees the one they are using.
 */
@Controller('me')
@WebSession()
export class MeHomeController {
  constructor(
    private readonly home: MeHomeService,
    private readonly later: MeHomeMoreService,
  ) {}

  @Get('home')
  @Access({ realm: 'app', auth: 'session', states: ['active'], role: 'any' })
  @RateLimit(L_HOME)
  read(@CurrentUser() actor: UserActor): Promise<MeHome> {
    return this.home.home(actor);
  }

  /** 088 and 016: what waits on the client, briefs to read, and the professionals they work with. */
  @Get('home/more')
  @Access({ realm: 'app', auth: 'session', states: ['active'], role: 'professional' })
  @RateLimit(L_HOME)
  more(@CurrentUser() actor: UserActor): Promise<MeHomeMore> {
    return this.later.more(actor);
  }
}
