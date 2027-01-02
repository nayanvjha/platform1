import { Body, Controller, Header, HttpCode, Post, Req } from '@nestjs/common';
import {
  RoomDesignsAsk,
  RoomDrawingAsk,
  RoomIdeasAsk,
  RoomPictureAsk,
  RoomStep,
  type RoomDesigns,
  type RoomDrawingDone,
  type RoomIdeas,
  type RoomPictureState,
  type RoomStepDone,
} from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import type { ActorRequest } from '../../common/access/access.guard';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { RoomEngineService } from './room-engine.service';
import { RoomIdeasService } from './room-ideas.service';
import { RoomPictureService } from './room-picture.service';
import { RoomTalkService } from './room-talk.service';

/**
 * One step on a person's room, signed in or not. The room comes with the request and goes
 * back with the answer: nothing is kept here. Tatva AI may read what a signed-in tester says
 * (`lab_room_talk`). 404 while `lab_room_page` is off.
 */
@Controller('room')
export class RoomEngineController {
  constructor(
    private readonly engine: RoomEngineService,
    private readonly talk: RoomTalkService,
    private readonly ideas: RoomIdeasService,
    private readonly pictures: RoomPictureService,
  ) {}

  @Post('step')
  @Access({ realm: 'app', auth: 'optional' })
  // Each step can be seconds of calculation, so this one closes when the counter cannot be read.
  @RateLimit({ id: 'L-ROOM-STEP', limit: 30, windowS: 60, key: 'ip', strict: true })
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  step(
    @Req() req: ActorRequest,
    @Body(new ZodPipe(RoomStep)) body: RoomStep,
  ): Promise<RoomStepDone> {
    return this.talk.step(req.actor, body);
  }

  @Post('drawing')
  @Access({ realm: 'app', auth: 'optional' })
  @RateLimit({ id: 'L-ROOM-DRAWING', limit: 60, windowS: 60, key: 'ip', strict: true })
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  drawing(@Body(new ZodPipe(RoomDrawingAsk)) body: RoomDrawingAsk): Promise<RoomDrawingDone> {
    return this.engine.drawing(body);
  }

  /** Worked out and drawn by code. 404 while `lab_room_designs` is off. */
  @Post('designs')
  @Access({ realm: 'app', auth: 'optional' })
  @RateLimit({ id: 'L-ROOM-DESIGNS', limit: 15, windowS: 60, key: 'ip', strict: true })
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  designs(@Body(new ZodPipe(RoomDesignsAsk)) body: RoomDesignsAsk): Promise<RoomDesigns> {
    return this.engine.designs(body);
  }

  /** Written by a model, for named testers. 404 while `lab_room_ideas` is off. */
  @Post('ideas')
  @WebSession()
  @Access({ realm: 'app', auth: 'session', states: ['active'], role: 'any' })
  @RateLimit({ id: 'L-ROOM-IDEAS', limit: 5, windowS: 60, key: 'user', strict: true })
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  write(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(RoomIdeasAsk)) body: RoomIdeasAsk,
  ): Promise<RoomIdeas> {
    return this.ideas.ask(actor, body);
  }

  /** 404 while `lab_room_picture` is off. */
  @Post('picture')
  @WebSession()
  @Access({ realm: 'app', auth: 'session', states: ['active'], role: 'any' })
  // Asked again every few seconds while a picture is made. What one costs has its own limits.
  @RateLimit({ id: 'L-ROOM-PICTURE', limit: 60, windowS: 60, key: 'user', strict: true })
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  picture(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(RoomPictureAsk)) body: RoomPictureAsk,
  ): Promise<RoomPictureState> {
    return this.pictures.ask(actor, body);
  }
}
