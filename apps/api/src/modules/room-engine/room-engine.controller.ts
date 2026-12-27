import { Body, Controller, Header, HttpCode, Post } from '@nestjs/common';
import {
  RoomDrawingAsk,
  RoomStep,
  type RoomDrawingDone,
  type RoomStepDone,
} from '@tatva/contracts';
import { Access } from '../../common/access/access.decorator';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { RoomEngineService } from './room-engine.service';

/**
 * One step on a person's room, signed in or not. The room comes with the request and goes
 * back with the answer: nothing is kept here. 404 while `lab_room_page` is off.
 */
@Controller('room')
export class RoomEngineController {
  constructor(private readonly engine: RoomEngineService) {}

  @Post('step')
  @Access({ realm: 'app', auth: 'optional' })
  // Each step can be seconds of calculation, so this one closes when the counter cannot be read.
  @RateLimit({ id: 'L-ROOM-STEP', limit: 30, windowS: 60, key: 'ip', strict: true })
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  step(@Body(new ZodPipe(RoomStep)) body: RoomStep): Promise<RoomStepDone> {
    return this.engine.step(body);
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
