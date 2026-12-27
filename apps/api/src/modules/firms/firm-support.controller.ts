import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { FirmSupportOpen, type FirmSupportAccess, type FirmSupportView } from '@tatva/contracts';
import { rolesFor } from '@tatva/core';
import { Access } from '../../common/access/access.decorator';
import { CurrentStaff, type StaffActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { ActionReason } from '../../common/http/action-reason';
import { RateLimit } from '../../common/rate-limit/rate-limit.decorator';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { FirmSupportService } from './firm-support.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const PATH = '/admin/firms/{firmId}/support-access';
const staff = (method: 'GET' | 'POST', path: string) =>
  Access({ realm: 'admin', auth: 'staff', staffRoles: rolesFor(method, path) });
const L_FIRM_SUPPORT = { id: 'L-FIRM-SUPPORT', limit: 30, windowS: 3_600, key: 'user' } as const;

/** Support looks into one firm. 404 while `lab_firm_support` is off, as it is everywhere. */
@Controller('admin/firms/:firmId/support-access')
export class FirmSupportController {
  constructor(private readonly support: FirmSupportService) {}

  @Post()
  @staff('POST', PATH)
  @RateLimit(L_FIRM_SUPPORT)
  open(
    @CurrentStaff() actor: StaffActor,
    @Param('firmId', uuid) firmId: string,
    @ActionReason('C2') reason: string,
    @Body(new ZodPipe(FirmSupportOpen)) body: FirmSupportOpen,
  ): Promise<FirmSupportAccess> {
    return this.support.open(actor, firmId, body, reason);
  }

  @Get(':accessId')
  @staff('GET', `${PATH}/{accessId}`)
  @Header('Cache-Control', 'no-store')
  read(
    @CurrentStaff() actor: StaffActor,
    @Param('firmId', uuid) firmId: string,
    @Param('accessId', uuid) accessId: string,
  ): Promise<FirmSupportView> {
    return this.support.read(actor, firmId, accessId);
  }

  @Post(':accessId/end')
  @HttpCode(204)
  @staff('POST', `${PATH}/{accessId}/end`)
  end(
    @CurrentStaff() actor: StaffActor,
    @Param('firmId', uuid) firmId: string,
    @Param('accessId', uuid) accessId: string,
  ): Promise<void> {
    return this.support.end(actor, firmId, accessId);
  }
}
