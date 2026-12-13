import { Controller, Get } from '@nestjs/common';
import type { ApprovalInbox } from '@tatva/contracts';
import { Access, WebSession } from '../../common/access/access.decorator';
import { CurrentUser, type UserActor } from '../../common/access/current-user.decorator';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ApprovalInboxService } from './approval-inbox.service';

/** Reads, as the project record's own reads: a suspended person still sees what was agreed. */
const READ = {
  realm: 'app',
  auth: 'session',
  states: ['active', 'suspended'],
  role: 'any',
} as const;
const L_INBOX = { id: 'approvals.inbox', limit: 120, windowS: 60, key: 'user' } as const;

/**
 * Design parity P2.17 (screen 073): the caller's approvals inbox across every job and home project.
 * A read over the existing sources; each list is null while its source's switch is off.
 */
@Controller('me/approvals')
@WebSession()
export class ApprovalInboxController {
  constructor(private readonly inbox: ApprovalInboxService) {}

  @Get()
  @Access(READ)
  @RateLimit(L_INBOX)
  read(@CurrentUser() actor: UserActor): Promise<ApprovalInbox> {
    return this.inbox.inbox(actor);
  }
}
