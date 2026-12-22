import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import {
  AdminAppealDecision,
  ModerationCasesQuery,
  type AdminAppealCase,
  type AdminAppealDecisionResult,
  type AdminAppealList,
  type ModerationCaseList,
} from '@tatva/contracts';
import { rolesFor } from '@tatva/core';
import type { Request } from 'express';
import { Access } from '../../common/access/access.decorator';
import { CurrentStaff, type StaffActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { readActionReason } from '../../common/http/action-reason';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { AppealsAdminService } from './appeals-admin.service';
import { ModerationQueueService } from './moderation-queue.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const staff = (method: 'GET' | 'POST', path: string) =>
  Access({ realm: 'admin', auth: 'staff', staffRoles: rolesFor(method, path) });

/**
 * PT-10 part 3 (FR-7 to FR-9). Every route answers 404 while `features.mvx_moderation_appeals` is
 * off, before the query, the reason or the body is read. LEGAL GATE: never on in production before
 * counsel signs (CQ-05, CQ-07).
 */
@Controller('admin')
export class AppealsAdminController {
  constructor(
    private readonly appeals: AppealsAdminService,
    private readonly queue: ModerationQueueService,
    private readonly flags: FeatureFlagsService,
  ) {}

  @Get('moderation-queue')
  @staff('GET', '/admin/moderation-queue')
  @Header('Cache-Control', 'no-store')
  async cases(@Req() req: Request): Promise<ModerationCaseList> {
    await this.flags.assertOn('mvx_moderation_appeals');
    return this.queue.list(new ZodPipe(ModerationCasesQuery).transform(req.query));
  }

  @Get('appeals')
  @staff('GET', '/admin/appeals')
  @Header('Cache-Control', 'no-store')
  async list(@CurrentStaff() actor: StaffActor): Promise<AdminAppealList> {
    await this.flags.assertOn('mvx_moderation_appeals');
    return this.appeals.list(actor);
  }

  /** The member's words: `X-Access-Reason`, audited `appeal.read_private` before the answer. */
  @Get('appeals/:id')
  @staff('GET', '/admin/appeals/{id}')
  @Header('Cache-Control', 'no-store')
  async case(
    @CurrentStaff() actor: StaffActor,
    @Param('id', uuid) id: string,
    @Req() req: Request,
  ): Promise<AdminAppealCase> {
    await this.flags.assertOn('mvx_moderation_appeals');
    return this.appeals.case(actor, id, readActionReason(req, 'R', 'X-Access-Reason'));
  }

  /** C1; never the staff member who made the first decision (AC-5). */
  @Post('appeals/:id/decision')
  @HttpCode(200)
  @staff('POST', '/admin/appeals/{id}/decision')
  async decide(
    @CurrentStaff() actor: StaffActor,
    @Param('id', uuid) id: string,
    @Req() req: Request,
    @Body() raw: unknown,
  ): Promise<AdminAppealDecisionResult> {
    await this.flags.assertOn('mvx_moderation_appeals');
    const reason = readActionReason(req, 'C1');
    return this.appeals.decide(actor, id, new ZodPipe(AdminAppealDecision).transform(raw), reason);
  }
}
