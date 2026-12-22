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
import {
  AddProfessionalNote,
  AdminProfessionalSearch,
  CheckQualification,
  ProfessionalListingAction,
  ProfessionalVerificationAction,
  type AdminProfessionalList,
  type AdminProfessionalNote,
  type AdminProfessionalRecord,
  type AdminProfessionalSummary,
  type AdminQualification,
  type ProfessionalStandingResult,
  type RevokeBadgeResult,
  type StaffBadges,
} from '@tatva/contracts';
import { rolesFor } from '@tatva/core';
import { Access } from '../../common/access/access.decorator';
import { CurrentStaff, type StaffActor } from '../../common/access/current-user.decorator';
import { ApiError } from '../../common/errors/api-error';
import { AccessReason, ActionReason } from '../../common/http/action-reason';
import { ZodPipe } from '../../common/validation/zod.pipe';
import { AdminProfessionalActions } from './admin-professional-actions.service';
import { TrustBadgesService } from '../trust-badges/trust-badges.service';
import { AdminProfessionalReads } from './admin-professional-reads.service';

const uuid = new ParseUUIDPipe({ exceptionFactory: () => new ApiError('NOT_FOUND') });
const staff = (method: 'GET' | 'POST', path: string) =>
  Access({ realm: 'admin', auth: 'staff', staffRoles: rolesFor(method, path) });

/**
 * The staff register of professionals (TATVA-DOCS/51 build spec C; matrix rows 118 to 124): counts,
 * list, record, internal notes, hide or show the listing, revoke or reinstate verification, mark a
 * qualification as checked. Documents stay on the case page (`admin/verifications/:id`), where each look is audited.
 */
@Controller('admin/professionals')
export class AdminProfessionalsController {
  constructor(
    private readonly reads: AdminProfessionalReads,
    private readonly actions: AdminProfessionalActions,
    private readonly badges: TrustBadgesService,
  ) {}

  @Get('summary')
  @staff('GET', '/admin/professionals/summary')
  @Header('Cache-Control', 'no-store')
  summary(): Promise<AdminProfessionalSummary> {
    return this.reads.summary();
  }

  @Post('search')
  @HttpCode(200)
  @staff('POST', '/admin/professionals/search')
  @Header('Cache-Control', 'no-store')
  search(
    @Body(new ZodPipe(AdminProfessionalSearch)) body: AdminProfessionalSearch,
  ): Promise<AdminProfessionalList> {
    return this.reads.search(body);
  }

  /** Audited `professional.read_private` with the access reason before anything is returned. */
  @Get(':id')
  @staff('GET', '/admin/professionals/{id}')
  @Header('Cache-Control', 'no-store')
  record(
    @CurrentStaff() actor: StaffActor,
    @Param('id', uuid) id: string,
    @AccessReason() reason: string,
  ): Promise<AdminProfessionalRecord> {
    return this.reads.record(actor, id, reason);
  }

  @Post(':id/notes')
  @staff('POST', '/admin/professionals/{id}/notes')
  note(
    @CurrentStaff() actor: StaffActor,
    @Param('id', uuid) id: string,
    @ActionReason('R') reason: string,
    @Body(new ZodPipe(AddProfessionalNote)) body: AddProfessionalNote,
  ): Promise<AdminProfessionalNote> {
    return this.actions.addNote(actor, id, body, reason);
  }

  @Post(':id/listing')
  @HttpCode(200)
  @staff('POST', '/admin/professionals/{id}/listing')
  listing(
    @CurrentStaff() actor: StaffActor,
    @Param('id', uuid) id: string,
    @ActionReason('C1') reason: string,
    @Body(new ZodPipe(ProfessionalListingAction)) body: ProfessionalListingAction,
  ): Promise<ProfessionalStandingResult> {
    return this.actions.setListing(actor, id, body.action, reason);
  }

  @Post(':id/qualifications/:qualificationId/check')
  @HttpCode(200)
  @staff('POST', '/admin/professionals/{id}/qualifications/{qualificationId}/check')
  checkQualification(
    @CurrentStaff() actor: StaffActor,
    @Param('id', uuid) id: string,
    @Param('qualificationId', uuid) qualificationId: string,
    @ActionReason('C1') reason: string,
    @Body(new ZodPipe(CheckQualification)) body: CheckQualification,
  ): Promise<AdminQualification> {
    return this.actions.checkQualification(actor, id, qualificationId, body, reason);
  }

  @Get(':id/badges')
  @staff('GET', '/admin/professionals/{id}/badges')
  badgeHistory(@Param('id', uuid) id: string): Promise<StaffBadges> {
    return this.badges.history(id);
  }

  /** HZ-11 FR-5: take a badge away with a reason; there is no route that grants one. */
  @Post(':id/badges/:badge/revoke')
  @HttpCode(200)
  @staff('POST', '/admin/professionals/{id}/badges/{badge}/revoke')
  revokeBadge(
    @CurrentStaff() actor: StaffActor,
    @Param('id', uuid) id: string,
    @Param('badge') badge: string,
    @ActionReason('C1') reason: string,
  ): Promise<RevokeBadgeResult> {
    return this.badges.revoke(actor, id, badge, reason);
  }

  /** C2 both ways: the shared rule (`standing.ts`) asks at least 10 characters. */
  @Post(':id/verification-status')
  @HttpCode(200)
  @staff('POST', '/admin/professionals/{id}/verification-status')
  verification(
    @CurrentStaff() actor: StaffActor,
    @Param('id', uuid) id: string,
    @ActionReason('C2') reason: string,
    @Body(new ZodPipe(ProfessionalVerificationAction)) body: ProfessionalVerificationAction,
  ): Promise<ProfessionalStandingResult> {
    return this.actions.setVerification(actor, id, body, reason);
  }
}
