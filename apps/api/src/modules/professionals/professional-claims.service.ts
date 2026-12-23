import { Inject, Injectable } from '@nestjs/common';
import {
  type ClaimKind,
  MANDATORY_CLAIMS_PROPOSED,
  type MandatoryClaimsSetting,
  type ProfessionalClaim,
  type ProfessionalClaimList,
  type PutClaim,
  SINGLE_VALUE_CLAIMS,
  claimValueIssue,
} from '@tatva/contracts';
import { type DbHandle, schema } from '@tatva/db';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import { indiaDate } from './claims-store';
import { ProfessionalsService } from './professionals.service';

type ClaimRow = typeof schema.professionalClaims.$inferSelect;

/** HZ-03 section 11: a rejected claim can be sent back at most this often in the window. */
export const RESUBMITS_MAX = 3;
export const RESUBMIT_WINDOW_DAYS = 30;

/**
 * The counter after one more resubmission of a rejected claim, or null when the limit is reached.
 * The window starts with its first resubmission and a new one opens once it has passed.
 */
export function nextResubmit(
  count: number,
  since: Date | null,
  now: Date,
): { resubmitCount: number; resubmitSince: Date } | null {
  if (!since || now.getTime() - since.getTime() >= RESUBMIT_WINDOW_DAYS * 86_400_000)
    return { resubmitCount: 1, resubmitSince: now };
  if (count >= RESUBMITS_MAX) return null;
  return { resubmitCount: count + 1, resubmitSince: since };
}

/** The claims a trade must give, in the setting's order, each once. */
export function requiredClaims(s: MandatoryClaimsSetting, needsRegistration: boolean): ClaimKind[] {
  return [...new Set([...(needsRegistration ? s.registration_trades : []), ...s.all_trades])];
}

/** The state after a professional saves a claim: never `verified` (FR-2); a changed verified value waits again (FR-7). */
export function claimStateAfterSave(
  cur: { state: ProfessionalClaim['state']; value: string } | null,
  value: string,
  submit: boolean,
): 'self_declared' | 'submitted' {
  if (cur?.state === 'verified' && cur.value !== value) return 'submitted';
  return submit ? 'submitted' : 'self_declared';
}

/** The member's view of a claim (no staff identity, the decision day only). */
export function claimView(r: ClaimRow): ProfessionalClaim {
  return {
    id: r.id,
    kind: r.kind,
    value: r.value,
    state: r.state,
    evidence_file_id: r.evidenceFileId,
    decided_on: r.decidedAt ? indiaDate(r.decidedAt) : null,
    reason_code: r.state === 'rejected' || r.state === 'submitted' ? r.reasonCode : null,
  };
}

/**
 * HZ-03 verification v2, the member side: a professional declares or submits claims with their
 * evidence. This route never writes `verified` or any decision column (FR-2); changing the value
 * of a verified single-value claim sends it back to `submitted` (FR-7). 404 while `mvx_pro_claims`
 * is off.
 */
@Injectable()
export class ProfessionalClaimsService {
  constructor(
    @Inject(DB) private readonly db: DbHandle,
    private readonly professionals: ProfessionalsService,
    private readonly settings: SettingsService,
  ) {}

  async assertOn(): Promise<void> {
    const s = SETTING.mvxProClaimsFeatures;
    if (!(await this.settings.get(s.key, s.schema)).enabled) throw new ApiError('NOT_FOUND');
  }

  private async pro(userId: string) {
    const row = await this.professionals.row(userId);
    if (!row) throw new ApiError('NOT_FOUND', { reason: 'not_started' });
    return row;
  }

  async list(userId: string): Promise<ProfessionalClaimList> {
    await this.assertOn();
    const row = await this.pro(userId);
    const claims = await this.db.db
      .select()
      .from(schema.professionalClaims)
      .where(eq(schema.professionalClaims.professionalId, row.id))
      .orderBy(asc(schema.professionalClaims.kind), asc(schema.professionalClaims.createdAt));
    return { claims: claims.map(claimView), required: await this.required(row) };
  }

  /** Which claims are required: the setting `verification.mandatory_claims` (D-MVX-04 not decided). */
  async required(row: NonNullable<Awaited<ReturnType<ProfessionalsService['row']>>>) {
    const held = await this.professionals.heldCategories(row, this.db.db);
    return this.requiredFor(
      held.some((c) => c.id === row.primaryCategoryId && c.requiresRegistration === 'coa'),
    );
  }

  /** The same answer for the member's list and the staff checklist. */
  async requiredFor(needsRegistration: boolean): Promise<ClaimKind[]> {
    const s = SETTING.mandatoryClaims;
    const set = (await this.settings.getOptional(s.key, s.schema)) ?? MANDATORY_CLAIMS_PROPOSED;
    return requiredClaims(set, needsRegistration);
  }

  async put(userId: string, body: PutClaim): Promise<ProfessionalClaimList> {
    await this.assertOn();
    const row = await this.pro(userId);
    const value = body.value.trim();
    const issue = claimValueIssue(body.kind, value);
    if (issue)
      throw new ApiError('VALIDATION_FAILED', { fields: [{ path: 'value', rule: issue }] });
    if (body.evidence_file_id) {
      const [owned] = await this.db.db
        .select({ id: schema.files.id })
        .from(schema.files)
        .where(
          and(
            eq(schema.files.id, body.evidence_file_id),
            eq(schema.files.ownerUserId, userId),
            // Only a private verification upload: never a public cover or portfolio photo, and the
            // one purpose staff may open.
            eq(schema.files.purpose, 'verification'),
            isNull(schema.files.deletedAt),
          ),
        );
      if (!owned) throw new ApiError('NOT_FOUND');
    }
    const t = schema.professionalClaims;
    await this.db.db.transaction(async (tx) => {
      const mine = and(eq(t.professionalId, row.id), eq(t.kind, body.kind));
      const [cur] = await tx
        .select()
        .from(t)
        .where(
          body.id
            ? and(mine, eq(t.id, body.id))
            : SINGLE_VALUE_CLAIMS.includes(body.kind)
              ? mine
              : and(mine, eq(t.value, value)),
        )
        .for('update');
      if (body.id && !cur) throw new ApiError('NOT_FOUND');
      if (cur && cur.value !== value) {
        const [twin] = await tx
          .select({ id: t.id })
          .from(t)
          .where(and(mine, eq(t.value, value)));
        if (twin)
          throw new ApiError('VALIDATION_FAILED', {
            fields: [{ path: 'value', rule: 'already_added' }],
          });
      }
      if (!cur) {
        // Only the columns the API role may write (0214): the query builder names every column of the
        // table, the staff ones too, and the database then refuses the whole row.
        await tx.execute(sql`
          INSERT INTO professional_claims (professional_id, kind, value, state, evidence_file_id)
          VALUES (${row.id}, ${body.kind}, ${value},
                  ${claimStateAfterSave(null, value, body.submit === true)}, ${body.evidence_file_id ?? null})`);
        return;
      }
      // The same value already verified stays verified: nothing to resubmit.
      if (cur.value === value && cur.state === 'verified') return;
      let resubmit: ReturnType<typeof nextResubmit> = null;
      if (cur.state === 'rejected') {
        resubmit = nextResubmit(cur.resubmitCount, cur.resubmitSince, new Date());
        if (!resubmit) throw new ApiError('RATE_LIMITED', { rule: 'claim_resubmits' });
      }
      await tx
        .update(t)
        .set({
          value,
          // FR-7: a changed value waits for a staff check again. The database clears the old
          // decision (0402, and 0405 for a refused claim sent again), so no stale staff decision
          // can stand behind a later `verified`.
          state: claimStateAfterSave(cur, value, body.submit === true),
          evidenceFileId: body.evidence_file_id ?? cur.evidenceFileId,
          ...resubmit,
          updatedAt: new Date(),
        })
        .where(eq(t.id, cur.id));
    });
    return this.list(userId);
  }
}
