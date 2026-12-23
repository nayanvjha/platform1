import { Body, Controller, Get, HttpCode, Put } from '@nestjs/common';
import { type LastOpened, SetLastOpened } from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { LastOpenedService } from './last-opened.service';

/** INT-08 FR-3: where the member left off, on the phone and on the web. */
@WebSession()
@Controller('me/last-project')
export class LastOpenedController {
  constructor(private readonly lastOpened: LastOpenedService) {}

  @Get()
  @Access({ realm: 'app', auth: 'session', states: ['active', 'suspended'], role: 'any' })
  get(@CurrentUser() actor: UserActor): Promise<LastOpened> {
    return this.lastOpened.get(actor.userId);
  }

  @Put()
  @HttpCode(204)
  @Access({ realm: 'app', auth: 'session', states: ['active'], role: 'any' })
  put(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(SetLastOpened)) body: SetLastOpened,
  ): Promise<void> {
    return this.lastOpened.put(actor.userId, body);
  }
}
