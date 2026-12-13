import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import {
  AddCaptureMeasurement,
  AddCapturePhoto,
  PlanId,
  PutCaptureNote,
  type SiteCaptureList,
  type SiteCaptureRoom,
} from '@tatva/contracts';
import type { PipeTransform } from '@nestjs/common';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { SiteCaptureService } from './site-capture.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
/** A plan room id (`PlanId`); anything else is a room that does not exist. */
const roomId: PipeTransform<string, string> = {
  transform: (v: string) => {
    if (!PlanId.safeParse(v).success) throw new ApiError('NOT_FOUND');
    return v;
  },
};
const READ = {
  realm: 'app',
  auth: 'session',
  states: ['active', 'suspended'],
  role: 'any',
} as const;
const WRITE = { realm: 'app', auth: 'session', states: ['active'], role: 'any' } as const;
const L_PLAN = {
  id: 'L-PLAN',
  limit: 60,
  windowS: 60,
  key: 'user',
  limitSetting: 'design_write_per_min',
} as const;

/**
 * Design parity P2.10 (screens 106 to 111): site capture over a plan's own rooms (in
 * `PLAN_ROUTE_NEEDS`: members read, owners and editors write). 404 while `features.plan_site_visit`
 * is off.
 */
@Controller('plans')
@WebSession()
export class SiteCaptureController {
  constructor(private readonly capture: SiteCaptureService) {}

  @Get(':id/site-capture')
  @Access(READ)
  list(@CurrentUser() actor: UserActor, @Param('id', uuid) id: string): Promise<SiteCaptureList> {
    return this.capture.list(actor, id);
  }

  @Get(':id/site-capture/rooms/:roomId')
  @Access(READ)
  room(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('roomId', roomId) room: string,
  ): Promise<SiteCaptureRoom> {
    return this.capture.room(actor, id, room);
  }

  @Post(':id/site-capture/rooms/:roomId/measurements')
  @Access(WRITE)
  @RateLimit(L_PLAN)
  @HttpCode(201)
  addMeasurement(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('roomId', roomId) room: string,
    @Body(new ZodPipe(AddCaptureMeasurement)) body: AddCaptureMeasurement,
  ): Promise<SiteCaptureRoom> {
    return this.capture.addMeasurement(actor, id, room, body);
  }

  @Post(':id/site-capture/rooms/:roomId/photos')
  @Access(WRITE)
  @RateLimit(L_PLAN)
  @HttpCode(201)
  addPhoto(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('roomId', roomId) room: string,
    @Body(new ZodPipe(AddCapturePhoto)) body: AddCapturePhoto,
  ): Promise<SiteCaptureRoom> {
    return this.capture.addPhoto(actor, id, room, body);
  }

  @Put(':id/site-capture/rooms/:roomId/note')
  @Access(WRITE)
  @RateLimit(L_PLAN)
  putNote(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Param('roomId', roomId) room: string,
    @Body(new ZodPipe(PutCaptureNote)) body: PutCaptureNote,
  ): Promise<SiteCaptureRoom> {
    return this.capture.putNote(actor, id, room, body);
  }
}
