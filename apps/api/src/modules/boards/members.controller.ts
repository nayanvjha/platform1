import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  AddBoardItem,
  InviteBoardMember,
  JoinBoardByLink,
  PatchBoardMember,
  SetBoardPrivacy,
  type AddBoardItemResult,
  type BoardAddedBy,
  type BoardInviteLink,
  type BoardPrivacyState,
  type JoinedBoard,
  type BoardActivity,
  type BoardDetail,
  type BoardInvitations,
  type BoardMembers,
  type InvitationSent,
  type SharedWithMe,
} from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { BoardMembersService } from './members.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const boardUuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('BOARD_NOT_FOUND') });
const READ = {
  realm: 'app',
  auth: 'session',
  states: ['active', 'suspended'],
  role: 'any',
} as const;
const WRITE = { realm: 'app', auth: 'session', states: ['active'], role: 'any' } as const;
/** L-32: the same bucket as every other board write. */
const L32 = {
  id: 'L-32',
  limit: 60,
  windowS: 60,
  key: 'user',
  limitSetting: 'boards_write_per_min',
} as const;
/** PT-05 section 11: invitations per member per day, apart from other writes (seed 242). */
const L_INVITE = {
  id: 'L-BOARD-INVITE',
  limit: 30,
  windowS: 86_400,
  key: 'user',
  limitSetting: 'boards_invites_per_day',
} as const;

/**
 * PT-05 collaborative boards. Registered before BoardsController so `invitations` and
 * `shared-with-me` are never read as a board id. 404 while `mvx_board_collab` is off.
 */
@Controller('boards')
@WebSession()
export class BoardMembersController {
  constructor(private readonly members: BoardMembersService) {}

  @Get('invitations')
  @Access(READ)
  invitations(@CurrentUser() actor: UserActor): Promise<BoardInvitations> {
    return this.members.invitations(actor);
  }

  @Get('shared-with-me')
  @Access(READ)
  sharedWithMe(@CurrentUser() actor: UserActor): Promise<SharedWithMe> {
    return this.members.sharedWithMe(actor);
  }

  @Post('invitations/:id/accept')
  @HttpCode(200)
  @Access(WRITE)
  @RateLimit(L32)
  accept(
    @CurrentUser() actor: UserActor,
    @Param('id', boardUuid) id: string,
  ): Promise<BoardMembers> {
    return this.members.accept(actor, id);
  }

  /** The token travels in the body, never in an address (it would reach logs). */
  @Post('invite-links/join')
  @HttpCode(200)
  @Access(WRITE)
  @RateLimit(L32)
  join(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(JoinBoardByLink)) body: JoinBoardByLink,
  ): Promise<JoinedBoard> {
    return this.members.joinByLink(actor, body.token);
  }

  @Get(':id/privacy')
  @Access(READ)
  privacy(
    @CurrentUser() actor: UserActor,
    @Param('id', boardUuid) id: string,
  ): Promise<BoardPrivacyState> {
    return this.members.privacy(actor, id);
  }

  @Put(':id/privacy')
  @Access(WRITE)
  @RateLimit(L32)
  setPrivacy(
    @CurrentUser() actor: UserActor,
    @Param('id', boardUuid) id: string,
    @Body(new ZodPipe(SetBoardPrivacy)) body: SetBoardPrivacy,
  ): Promise<BoardPrivacyState> {
    return this.members.setPrivacy(actor, id, body.privacy);
  }

  @Post(':id/invite-link')
  @HttpCode(200)
  @Access(WRITE)
  @RateLimit(L32)
  createLink(
    @CurrentUser() actor: UserActor,
    @Param('id', boardUuid) id: string,
  ): Promise<BoardInviteLink> {
    return this.members.createLink(actor, id);
  }

  @Delete(':id/invite-link')
  @Access(WRITE)
  @RateLimit(L32)
  revokeLink(
    @CurrentUser() actor: UserActor,
    @Param('id', boardUuid) id: string,
  ): Promise<BoardPrivacyState> {
    return this.members.revokeLink(actor, id);
  }

  @Get(':id/members')
  @Access(READ)
  list(@CurrentUser() actor: UserActor, @Param('id', boardUuid) id: string): Promise<BoardMembers> {
    return this.members.list(actor, id);
  }

  @Post(':id/members')
  @HttpCode(200)
  @Access(WRITE)
  @RateLimit(L_INVITE)
  invite(
    @CurrentUser() actor: UserActor,
    @Param('id', boardUuid) id: string,
    @Body(new ZodPipe(InviteBoardMember)) body: InviteBoardMember,
  ): Promise<InvitationSent> {
    return this.members.invite(actor, id, body);
  }

  @Patch(':id/members/:userId')
  @Access(WRITE)
  @RateLimit(L32)
  changeRole(
    @CurrentUser() actor: UserActor,
    @Param('id', boardUuid) id: string,
    @Param('userId', uuid) userId: string,
    @Body(new ZodPipe(PatchBoardMember)) body: PatchBoardMember,
  ): Promise<BoardMembers> {
    return this.members.changeRole(actor, id, userId, body);
  }

  @Delete(':id/members/:userId')
  @HttpCode(204)
  @Access(WRITE)
  @RateLimit(L32)
  remove(
    @CurrentUser() actor: UserActor,
    @Param('id', boardUuid) id: string,
    @Param('userId', uuid) userId: string,
  ): Promise<void> {
    return this.members.remove(actor, id, userId);
  }

  @Get(':id/activity')
  @Access(READ)
  activity(
    @CurrentUser() actor: UserActor,
    @Param('id', boardUuid) id: string,
  ): Promise<BoardActivity> {
    return this.members.activity(actor, id);
  }

  @Post(':id/member-items')
  @Access(WRITE)
  @RateLimit(L32)
  async addItem(
    @CurrentUser() actor: UserActor,
    @Param('id', boardUuid) id: string,
    @Body(new ZodPipe(AddBoardItem)) body: AddBoardItem,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AddBoardItemResult> {
    const result = await this.members.addItem(actor, id, body, key);
    res.status(result.status);
    if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
    return result.body;
  }

  @Delete(':id/member-items/:itemId')
  @HttpCode(204)
  @Access(WRITE)
  @RateLimit(L32)
  removeItem(
    @CurrentUser() actor: UserActor,
    @Param('id', boardUuid) id: string,
    @Param('itemId', uuid) itemId: string,
  ): Promise<void> {
    return this.members.removeItem(actor, id, itemId);
  }

  @Get(':id/added-by')
  @Access(READ)
  addedBy(
    @CurrentUser() actor: UserActor,
    @Param('id', boardUuid) id: string,
  ): Promise<BoardAddedBy> {
    return this.members.addedBy(actor, id);
  }

  @Get(':id/as-member')
  @Access(READ)
  view(@CurrentUser() actor: UserActor, @Param('id', boardUuid) id: string): Promise<BoardDetail> {
    return this.members.view(actor, id);
  }
}
