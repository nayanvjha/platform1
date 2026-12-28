import { Body, Controller, Header, HttpCode, Post, Req } from '@nestjs/common';
import {
  RoomDrawingAsk,
  RoomStep,
  type RoomDrawingDone,
  type RoomStepDone,
} from '@tatva/contracts';
import { Access } from '../../common/access/access.decorator';
import type { ActorRequest } from '../../common/access/access.guard';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { RoomEngineService } from './room-engine.service';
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
}
