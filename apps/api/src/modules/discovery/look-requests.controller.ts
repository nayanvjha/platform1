import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import {
  AdminLookRequestPatch,
  AdminLookRequestsQuery,
  LookRequestCreate,
  type AdminLookRequest,
  type AdminLookRequestList,
  type LookRequestCreated,
} from '@tatva/contracts';
import { rolesFor } from '@tatva/core';
import type { Response } from 'express';
import { Access, WebSession } from '../../common/access/access.decorator';
import {
  CurrentStaff,
  CurrentUser,
  type StaffActor,
  type UserActor,
} from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { ActionReason } from '../../common/http/action-reason';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { LookRequestsService } from './look-requests.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const L_SEND = { id: 'discovery.look-request', limit: 10, windowS: 86_400, key: 'user' } as const;

/** INT-03 FR-8: "Tell us what you need". 404 while `mvx_look_search` is off. */
@Controller('discovery')
export class LookRequestsController {
  constructor(private readonly requests: LookRequestsService) {}

  @Post('look-requests')
  @WebSession()
  @Access({ realm: 'app', auth: 'session', states: ['active'], role: 'homeowner' })
  @RateLimit(L_SEND)
  async create(
    @CurrentUser() actor: UserActor,
    @Body(new ZodPipe(LookRequestCreate)) body: LookRequestCreate,
    @Headers('idempotency-key') key: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LookRequestCreated> {
    const result = await this.requests.create(actor, body, key);
    res.status(result.status);
    if (result.replayed) res.setHeader('Idempotent-Replayed', 'true');
    return result.body;
  }
}

/** The staff side. It stays readable with the switch off: what was sent still needs an answer. */
@Controller('admin/look-requests')
export class AdminLookRequestsController {
  constructor(private readonly requests: LookRequestsService) {}

  @Get()
  @Access({
    realm: 'admin',
    auth: 'staff',
    staffRoles: rolesFor('GET', '/admin/look-requests'),
  })
  @Header('Cache-Control', 'no-store')
  list(
    @Query(new ZodPipe(AdminLookRequestsQuery)) query: AdminLookRequestsQuery,
  ): Promise<AdminLookRequestList> {
    return this.requests.list(query.status);
  }

  @Patch(':id')
  @Access({
    realm: 'admin',
    auth: 'staff',
    staffRoles: rolesFor('PATCH', '/admin/look-requests/{id}'),
  })
  setStatus(
    @CurrentStaff() staff: StaffActor,
    @Param('id', uuid) id: string,
    @ActionReason('R') reason: string,
    @Body(new ZodPipe(AdminLookRequestPatch)) body: AdminLookRequestPatch,
  ): Promise<AdminLookRequest> {
    return this.requests.setStatus(staff, id, body.status, reason);
  }
}
