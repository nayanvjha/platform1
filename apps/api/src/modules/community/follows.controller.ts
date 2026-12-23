import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import {
  FollowingQuery,
  FollowKind,
  HomesQuery,
  type FollowingPage,
  type FollowState,
  type HomesPage,
  type HomeStoryState,
} from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import type { ActorRequest } from '../../common/access/access.guard';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { FollowsService } from './follows.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const OPTIONAL = { realm: 'app', auth: 'optional' } as const;
const READ = {
  realm: 'app',
  auth: 'session',
  states: ['active', 'suspended'],
  role: 'any',
} as const;
const WRITE = { realm: 'app', auth: 'session', states: ['active'], role: 'any' } as const;
const L_HOMES = { id: 'L-HOMES', limit: 120, windowS: 60, key: 'user' } as const;
const L_FOLLOW = { id: 'L-FOLLOW', limit: 60, windowS: 60, key: 'user' } as const;

/** An unknown kind is not there, as an unknown id is not. */
function kindOf(value: string): FollowKind {
  const kind = FollowKind.safeParse(value);
  if (!kind.success) throw new ApiError('NOT_FOUND');
  return kind.data;
}

/** PT-09: homes and Following. 404 while `mvx_community_follows` is off. */
@Controller('community')
@WebSession()
export class HomesController {
  constructor(private readonly follows: FollowsService) {}

  @Get('homes')
  @Access(OPTIONAL)
  @RateLimit(L_HOMES)
  homes(
    @Req() req: ActorRequest,
    @Query(new ZodPipe(HomesQuery)) query: HomesQuery,
  ): Promise<HomesPage> {
    return this.follows.homes(req.actor, query);
  }

  @Get('homes/:id')
  @Access(OPTIONAL)
  @RateLimit(L_HOMES)
  state(
    @Req() req: ActorRequest,
    @Param('id', uuid) id: string,
  ): Promise<HomeStoryState> {
    return this.follows.homeState(req.actor, id);
  }

  @Get('following')
  @Access(READ)
  @RateLimit(L_HOMES)
  following(
    @CurrentUser() actor: UserActor,
    @Query(new ZodPipe(FollowingQuery)) query: FollowingQuery,
  ): Promise<FollowingPage> {
    return this.follows.following(actor, query);
  }
}

/** PT-09: follow and unfollow, private to the member. 404 while `mvx_community_follows` is off. */
@Controller('follows')
@WebSession()
export class FollowsController {
  constructor(private readonly follows: FollowsService) {}

  @Put(':kind/:id')
  @Access(WRITE)
  @RateLimit(L_FOLLOW)
  follow(
    @CurrentUser() actor: UserActor,
    @Param('kind') kind: string,
    @Param('id', uuid) id: string,
  ): Promise<FollowState> {
    return this.follows.follow(actor, kindOf(kind), id);
  }

  @Delete(':kind/:id')
  @HttpCode(204)
  @Access(WRITE)
  @RateLimit(L_FOLLOW)
  unfollow(
    @CurrentUser() actor: UserActor,
    @Param('kind') kind: string,
    @Param('id', uuid) id: string,
  ): Promise<void> {
    return this.follows.unfollow(actor, kindOf(kind), id);
  }
}
