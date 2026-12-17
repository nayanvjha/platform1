import { Inject, Injectable } from '@nestjs/common';
import type {
  AddProfessionalNote,
  AdminProfessionalNote,
  AdminQualification,
  CheckQualification,
  ProfessionalStandingResult,
  ProfessionalVerificationAction,
} from '@tatva/contracts';
import { schema, type DbHandle } from '@tatva/db';
import { and, eq, sql } from 'drizzle-orm';
import type { StaffActor } from '../../common/access/current-user.decorator';
import { AuditService } from '../../common/audit/audit.service';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { reinstateVerification, revokeVerification } from '../verification/standing';
import { AdminProfessionalReads } from './admin-professional-reads.service';

interface Subject {
  id: string;
  listing_hidden_at: Date | null;
  is_self: boolean;
}

/**
 * What staff do to a professional outside a verification case. Every write is one transaction with its
 * audit row and reason. Hiding a listing changes nothing else: verification, conversations and the
 * professional's own screens stay, and the professional is not notified (recorded as not built).
 */
@Injectable()
export class AdminProfessionalActions {
  constructor(
    @Inject(DB) private readonly db: DbHandle,
    private readonly reads: AdminProfessionalReads,
    private readonly audit: AuditService,
  ) {}

  /** The audit row says that a note was added, never what it says: notes are erased, audit is not. */
  async addNote(
    staff: StaffActor,
    professionalId: string,
    body: AddProfessionalNote,
    reason: string,
  ): Promise<AdminProfessionalNote> {
    return this.db.db.transaction(async (tx) => {
      const pro = await this.lock(tx, staff, professionalId);
      const [note] = await tx
        .insert(schema.professionalNotes)
        .values({ professionalId: pro.id, staffId: staff.staffId, body: body.body })
        .returning();
      await this.audit.write(tx, {
        actor: { actorType: 'staff', actorId: staff.staffId, reason },
        action: 'professional.note_add',
        entityType: 'professional',
        entityId: pro.id,
        after: { note_id: note!.id, length: body.body.length },
      });
      const [me] = await tx
        .select({ name: schema.staff.name })
        .from(schema.staff)
        .where(eq(schema.staff.id, staff.staffId));
      return {
        id: note!.id,
        body: note!.body,
        staff_name: me?.name ?? null,
        created_at: note!.createdAt.toISOString(),
      };
    });
  }

  /** Hide or show. The same staff member may undo it: nothing is judged, unlike a suspension. */
  async setListing(
    staff: StaffActor,
    professionalId: string,
    action: 'hide' | 'show',
    reason: string,
  ): Promise<ProfessionalStandingResult> {
    await this.db.db.transaction(async (tx) => {
      const pro = await this.lock(tx, staff, professionalId);
      if (pro.is_self) throw new ApiError('SELF_ACTION_NOT_ALLOWED');
      const hidden = pro.listing_hidden_at !== null;
      if (hidden === (action === 'hide')) {
        throw new ApiError('INVALID_STATE', { listing: hidden ? 'hidden' : 'shown' });
      }
      const now = new Date();
      await tx
        .update(schema.professionals)
        .set(
          action === 'hide'
            ? { listingHiddenAt: now, listingHiddenByStaffId: staff.staffId }
            : { listingHiddenAt: null, listingHiddenByStaffId: null },
        )
        .where(eq(schema.professionals.id, pro.id));
      await this.audit.write(tx, {
        actor: { actorType: 'staff', actorId: staff.staffId, reason },
        action: action === 'hide' ? 'professional.listing_hide' : 'professional.listing_show',
        entityType: 'professional',
        entityId: pro.id,
        before: { listing_hidden: hidden },
        after: { listing_hidden: !hidden },
      });
    });
    return this.reads.standing(professionalId);
  }

  /**
   * Mark a stated qualification as checked, or take the mark away (D-PM-08). The professional's row is
   * locked as the owner's edit locks it, and touched so open marketplace screens follow. The audit row
   * names the entry by id: what it says is the person's own text and is erased with them.
   */
  async checkQualification(
    staff: StaffActor,
    professionalId: string,
    qualificationId: string,
    body: CheckQualification,
    reason: string,
  ): Promise<AdminQualification> {
    return this.db.db.transaction(async (tx) => {
      const pro = await this.lock(tx, staff, professionalId);
      if (pro.is_self) throw new ApiError('SELF_ACTION_NOT_ALLOWED');
      const q = schema.professionalQualifications;
      const [current] = await tx
        .select()
        .from(q)
        .where(and(eq(q.id, qualificationId), eq(q.professionalId, pro.id)));
      if (!current) throw new ApiError('NOT_FOUND');
      if (
        body.if_updated_at !== undefined &&
        current.updatedAt.getTime() !== Date.parse(body.if_updated_at)
      ) {
        throw new ApiError('INVALID_STATE', {
          reason: 'changed',
          updated_at: current.updatedAt.toISOString(),
        });
      }
      const was = current.checkedAt !== null;
      if (was === body.checked) throw new ApiError('INVALID_STATE', { checked: was });
      await tx
        .update(q)
        .set(
          body.checked
            ? { checkedAt: new Date(), checkedByStaffId: staff.staffId }
            : { checkedAt: null, checkedByStaffId: null },
        )
        .where(eq(q.id, current.id));
      await tx
        .update(schema.professionals)
        .set({ updatedAt: sql`now()` })
        .where(eq(schema.professionals.id, pro.id));
      await this.audit.write(tx, {
        actor: { actorType: 'staff', actorId: staff.staffId, reason },
        action: body.checked
          ? 'professional.qualification_check'
          : 'professional.qualification_uncheck',
        entityType: 'professional',
        entityId: pro.id,
        before: { checked: was },
        after: { qualification_id: current.id, checked: body.checked },
      });
      return (await this.reads.qualifications(pro.id, tx)).find((x) => x.id === current.id)!;
    });
  }

  /** Revoke or reinstate through the same code as the command line (D-P7-13). */
  async setVerification(
    staff: StaffActor,
    professionalId: string,
    body: ProfessionalVerificationAction,
    reason: string,
  ): Promise<ProfessionalStandingResult> {
    const who = { professional: professionalId, by: { id: staff.staffId }, reason };
    const result =
      body.action === 'revoke'
        ? await revokeVerification(this.db, { ...who, reasonCode: body.reason_code })
        : await reinstateVerification(this.db, who);
    if (!result.ok) throw new ApiError(result.code);
    return this.reads.standing(professionalId);
  }

  private async lock(tx: Tx, staff: StaffActor, id: string): Promise<Subject> {
    const [row] = (await tx.execute(sql`
      SELECT pr.id, pr.listing_hidden_at,
             (u.email_verified_at IS NOT NULL AND lower(u.email::text) = lower(s.email::text)) AS is_self
        FROM professionals pr JOIN users u ON u.id = pr.user_id, staff s
       WHERE pr.id = ${id} AND pr.deleted_at IS NULL AND s.id = ${staff.staffId}
       FOR UPDATE OF pr`)) as unknown as Subject[];
    if (!row) throw new ApiError('NOT_FOUND');
    return row;
  }
}
