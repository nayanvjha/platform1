import { RevocationReasonCode } from '@tatva/contracts';
import { ntf13Revoked, ntf51Reinstated, verificationStandingDedupeKey } from '@tatva/core';
import { schema, type DbHandle } from '@tatva/db';
import { and, eq, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import type { Tx } from '../../common/database/transaction';
import { professionalStandingLine } from '../conversations/standing-lines';
import { NotificationService } from '../notifications/notification.service';
import { listedNow } from './listed';
import { professionalTransition } from './state';

/**
 * Revoke and reinstate verification (D-P7-13; P7-PLAN §8), shared by the command line
 * (`cli/verification.ts`) and the console (`admin-professionals`). It was command line only as a
 * launch cut (MVP-D-119), replaced by the founder's brief of 16 Dec 2026.
 * The staff member, named by email (command line) or id (console session), must be an active ops or
 * super admin and not the professional's own account; the audit row names them with the reason. Revoke hides the profile (the verified-only rule, D-P7-18) and its published projects;
 * conversations continue (MVP-D-056). Reinstate must be done by someone other than the revoker
 * (`SELF_ACTION_NOT_ALLOWED`). Both write the history row and the in-app notice (NTF-13, NTF-51)
 * and print the blast radius. Nothing personal is printed.
 */
const Email = z.string().trim().toLowerCase().email().max(254);
const Reason = z.string().trim().min(10).max(500);
const Target = z.string().trim().min(1).max(120);

export type VerificationCliResult =
  | { ok: true; message: string }
  | {
      ok: false;
      code: 'NOT_FOUND' | 'INVALID_STATE' | 'STAFF_ROLE_REQUIRED' | 'SELF_ACTION_NOT_ALLOWED';
      message: string;
    };

/** Who acts: the command line names an email, the console session an id. */
export type StandingStaff = { email: string } | { id: string };

type ProRow = typeof schema.professionals.$inferSelect;

export async function revokeVerification(
  handle: DbHandle,
  input: { professional: string; by: string | StandingStaff; reasonCode: string; reason: string },
): Promise<VerificationCliResult> {
  const reasonCode = RevocationReasonCode.parse(input.reasonCode);
  const reason = Reason.parse(input.reason);
  const target = Target.parse(input.professional);
  return handle.db.transaction(async (tx) => {
    const staff = await decider(tx, input.by);
    if (!staff) return staffRefused();
    const pro = await lockProfessional(tx, target);
    if (!pro) return notFound();
    if (await isOwnAccount(tx, staff.email, pro.userId)) return ownAccount();
    if (professionalTransition(pro.verificationStatus, 'revoke') !== 'suspended') {
      return {
        ok: false,
        code: 'INVALID_STATE',
        message: `Only a verified professional can be revoked (status: ${pro.verificationStatus}).`,
      } as const;
    }
    const now = new Date();
    await tx
      .update(schema.professionals)
      .set({
        verificationStatus: 'suspended',
        verificationSuspendedAt: now,
        verificationSuspensionReasonCode: reasonCode,
        verificationSuspendedByStaffId: staff.id,
      })
      .where(eq(schema.professionals.id, pro.id));
    // An open re-review cannot be decided while suspended: it is withdrawn (D-P7-73).
    const withdrawn = await tx
      .update(schema.verificationCases)
      .set({ status: 'withdrawn' })
      .where(
        and(
          eq(schema.verificationCases.professionalId, pro.id),
          inArray(schema.verificationCases.status, ['pending', 'needs_more']),
        ),
      )
      .returning({ id: schema.verificationCases.id });
    for (const c of withdrawn) {
      await tx
        .insert(schema.verificationEvents)
        .values({ professionalId: pro.id, caseId: c.id, kind: 'withdrawn', staffId: staff.id });
    }
    const [event] = await tx
      .insert(schema.verificationEvents)
      .values({ professionalId: pro.id, kind: 'suspended', staffId: staff.id, reasonCode })
      .returning({ id: schema.verificationEvents.id });
    await new AuditService().write(tx, {
      actor: { actorType: 'staff', actorId: staff.id, reason },
      action: 'verification.revoke',
      entityType: 'professional',
      entityId: pro.id,
      before: { verification_status: pro.verificationStatus },
      after: {
        verification_status: 'suspended',
        reason_code: reasonCode,
        rereviews_withdrawn: withdrawn.length,
      },
    });
    await new NotificationService(handle).emit(tx, {
      userId: pro.userId,
      copy: ntf13Revoked(reasonCode),
      entity: { type: 'professional', id: pro.id },
      dedupeKey: verificationStandingDedupeKey('NTF-13', pro.id, event!.id),
    });
    const conversations = await professionalStandingLine(tx, pro.id, 'professional_unavailable');
    const published = await publishedProjects(tx, pro.id);
    return {
      ok: true,
      message:
        `Revoked verification of professional ${pro.id}. The profile and ${published} published ` +
        `project${published === 1 ? '' : 's'} are hidden; ${conversations} open ` +
        `conversation${conversations === 1 ? '' : 's'} continue.`,
    } as const;
  });
}

export async function reinstateVerification(
  handle: DbHandle,
  input: { professional: string; by: string | StandingStaff; reason: string },
): Promise<VerificationCliResult> {
  const reason = Reason.parse(input.reason);
  const target = Target.parse(input.professional);
  return handle.db.transaction(async (tx) => {
    const staff = await decider(tx, input.by);
    if (!staff) return staffRefused();
    const pro = await lockProfessional(tx, target);
    if (!pro) return notFound();
    if (await isOwnAccount(tx, staff.email, pro.userId)) return ownAccount();
    if (professionalTransition(pro.verificationStatus, 'reinstate') !== 'verified') {
      return {
        ok: false,
        code: 'INVALID_STATE',
        message: `Only a revoked professional can be reinstated (status: ${pro.verificationStatus}).`,
      } as const;
    }
    if (pro.verificationSuspendedByStaffId === staff.id) {
      return {
        ok: false,
        code: 'SELF_ACTION_NOT_ALLOWED',
        message: 'The staff member who revoked cannot reinstate; ask a colleague.',
      } as const;
    }
    await tx
      .update(schema.professionals)
      .set({
        verificationStatus: 'verified',
        verificationSuspendedAt: null,
        verificationSuspensionReasonCode: null,
        verificationSuspendedByStaffId: null,
        // verified_at is kept (the first verification date, D-P7-13); it is never null here.
        verifiedAt: pro.verifiedAt ?? new Date(),
      })
      .where(eq(schema.professionals.id, pro.id));
    const [event] = await tx
      .insert(schema.verificationEvents)
      .values({ professionalId: pro.id, kind: 'reinstated', staffId: staff.id })
      .returning({ id: schema.verificationEvents.id });
    await new AuditService().write(tx, {
      actor: { actorType: 'staff', actorId: staff.id, reason },
      action: 'verification.reinstate',
      entityType: 'professional',
      entityId: pro.id,
      before: {
        verification_status: 'suspended',
        reason_code: pro.verificationSuspensionReasonCode,
      },
      after: { verification_status: 'verified' },
    });
    const listed = await listedNow(tx, pro.id);
    await new NotificationService(handle).emit(tx, {
      userId: pro.userId,
      copy: ntf51Reinstated(listed),
      entity: { type: 'professional', id: pro.id },
      dedupeKey: verificationStandingDedupeKey('NTF-51', pro.id, event!.id),
    });
    await professionalStandingLine(tx, pro.id, 'professional_available');
    const published = await publishedProjects(tx, pro.id);
    return {
      ok: true,
      message:
        `Reinstated verification of professional ${pro.id}. ` +
        (listed
          ? `The profile and ${published} published project${published === 1 ? '' : 's'} are visible again.`
          : 'The profile stays hidden until it has everything homeowners need.'),
    } as const;
  });
}

/** An active ops or super admin (support has no verification access, D-P7-39). */
async function decider(tx: Tx, by: string | StandingStaff) {
  const who = typeof by === 'string' ? { email: by } : by;
  const [row] = await tx
    .select({
      id: schema.staff.id,
      email: schema.staff.email,
      role: schema.staff.role,
      status: schema.staff.status,
    })
    .from(schema.staff)
    .where(
      'id' in who ? eq(schema.staff.id, who.id) : eq(schema.staff.email, Email.parse(who.email)),
    );
  if (!row || row.status === 'disabled' || row.role === 'support') return null;
  // By id the staff session already passed the access guard, which decides who may sign in (D-PM-12).
  if (!('id' in who) && row.status !== 'active') return null;
  return row;
}

/** Staff never act on their own member account (D-P14-20; only a verified email counts). */
async function isOwnAccount(tx: Tx, staffEmail: string, userId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(
      and(
        eq(schema.users.id, userId),
        isNotNull(schema.users.emailVerifiedAt),
        sql`lower(${schema.users.email}::text) = lower(${staffEmail})`,
      ),
    );
  return row !== undefined;
}

/** By id or by current slug, never a tombstone; locked for the change. */
async function lockProfessional(tx: Tx, target: string): Promise<ProRow | null> {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(target);
  const [row] = await tx
    .select()
    .from(schema.professionals)
    .where(
      and(
        isUuid
          ? or(eq(schema.professionals.id, target), eq(schema.professionals.slug, target))
          : eq(schema.professionals.slug, target),
        isNull(schema.professionals.deletedAt),
      ),
    )
    .for('update');
  return row ?? null;
}

async function publishedProjects(tx: Tx, professionalId: string): Promise<number> {
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.portfolioProjects)
    .where(
      and(
        eq(schema.portfolioProjects.professionalId, professionalId),
        eq(schema.portfolioProjects.status, 'published'),
        isNull(schema.portfolioProjects.deletedAt),
      ),
    );
  return Number(row?.n ?? 0);
}

const notFound = () =>
  ({ ok: false, code: 'NOT_FOUND', message: 'No professional with this id or slug.' }) as const;
const ownAccount = () =>
  ({
    ok: false,
    code: 'SELF_ACTION_NOT_ALLOWED',
    message: 'Staff cannot act on their own account; ask a colleague.',
  }) as const;
const staffRefused = () =>
  ({
    ok: false,
    code: 'STAFF_ROLE_REQUIRED',
    message: 'The --by email must be an active ops or super admin.',
  }) as const;
