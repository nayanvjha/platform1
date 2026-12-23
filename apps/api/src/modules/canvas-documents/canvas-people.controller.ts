import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CanvasInviteCreate, type CanvasAccessList, type CanvasInvite } from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { MEMBER_READ, MEMBER_WRITE } from '../../common/access/policies';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { CanvasPeopleService } from './canvas-people.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const L_READ = { id: 'canvas.doc.read', limit: 240, windowS: 60, key: 'user' } as const;
/** MB-07: 10 invitations a day for each person. */
const L_INVITE = { id: 'canvas.invite', limit: 10, windowS: 86_400, key: 'user' } as const;

/** MB-07: the People sheet of one moodboard (`mvx_moodboard_notes`). */
@Controller('canvas/documents')
@WebSession()
export class CanvasPeopleController {
  constructor(private readonly people: CanvasPeopleService) {}

  @Get(':id/access')
  @Access(MEMBER_READ)
  @RateLimit(L_READ)
  list(@CurrentUser() actor: UserActor, @Param('id', uuid) id: string): Promise<CanvasAccessList> {
    return this.people.list(actor, id);
  }

  @Post(':id/invites')
  @Access(MEMBER_WRITE)
  @RateLimit(L_INVITE)
  invite(
    @CurrentUser() actor: UserActor,
    @Param('id', uuid) id: string,
    @Body(new ZodPipe(CanvasInviteCreate)) body: CanvasInviteCreate,
  ): Promise<CanvasInvite> {
    return this.people.invite(actor, id, body);
  }
}
