import { Body, Controller, Get, Header, Param, ParseUUIDPipe, Put, Query } from '@nestjs/common';
import {
  HomeRoomPut,
  HomeRoomQuery,
  type HomeRoomList,
  type HomeRoomRead,
  type HomeRoomSaved,
} from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { HomeRoomsService } from './home-rooms.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const READ = {
  realm: 'app',
  auth: 'session',
  states: ['active', 'suspended'],
  role: 'any',
} as const;
const WRITE = { ...READ, states: ['active'] } as const;

/** The caller's own rooms. 404 while `lab_room_save` is off. */
@Controller('home-rooms')
@WebSession()
export class HomeRoomsController {
  constructor(private readonly rooms: HomeRoomsService) {}

  @Get()
  @Access(READ)
  @RateLimit({ id: 'L-ROOMS-READ', limit: 120, windowS: 60, key: 'user' })
  @Header('Cache-Control', 'private, no-store')
  list(
    @CurrentUser() actor: UserActor,
    @Query(new ZodPipe(HomeRoomQuery)) query: HomeRoomQuery,
  ): Promise<HomeRoomList> {
    return this.rooms.list(actor, query.project_id);
  }

  @Get(':id')
  @Access(READ)
  @RateLimit({ id: 'L-ROOMS-READ', limit: 120, windowS: 60, key: 'user' })
  @Header('Cache-Control', 'private, no-store')
  open(@CurrentUser() actor: UserActor, @Param('id', uuid) id: string): Promise<HomeRoomRead> {
    return this.rooms.open(actor, id);
  }

  @Put(':id')
  @Access(WRITE)
  @RateLimit({ id: 'L-ROOMS-SAVE', limit: 60, windowS: 60, key: 'user' })
  @Header('Cache-Control', 'private, no-store')
  save(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(HomeRoomPut)) body: HomeRoomPut,
  ): Promise<HomeRoomSaved> {
    return this.rooms.save(actor, id, body);
  }
}
