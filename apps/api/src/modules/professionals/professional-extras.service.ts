import { Inject, Injectable } from '@nestjs/common';
import type {
  ProfessionalExtrasSelf,
  QualificationInput,
  RateInput,
  ValidationFieldIssue,
} from '@tatva/contracts';
import { rateBasesFor } from '@tatva/core';
import { type DbHandle, schema } from '@tatva/db';
import type { Storage } from '@tatva/storage';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { AuditService } from '../../common/audit/audit.service';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { DB, STORAGE } from '../../infra/infra.module';
import { checkProfileImage, dropWaitingFile, ownImageUrl } from './profile-image';
import { ProfessionalsService } from './professionals.service';

type ProRow = typeof schema.professionals.$inferSelect;
type Action = 'logo' | 'qualifications' | 'rates';

/**
 * Logo, qualifications and typical prices of the signed-in professional (D-PM-06 to D-PM-09). Own row
 * only, resolved from the session. Each write locks the professional's row, as staff do, so a check
 * and an edit never interleave, and touches it so the marketplace revision moves. Audit rows hold
 * counts, never what was typed.
 */
@Injectable()
export class ProfessionalExtrasService {
  constructor(
    @Inject(DB) private readonly db: DbHandle,
    @Inject(STORAGE) private readonly storage: Storage,
    private readonly professionals: ProfessionalsService,
    private readonly audit: AuditService,
  ) {}

  async get(userId: string): Promise<ProfessionalExtrasSelf> {
    const row = await this.professionals.row(userId);
    if (!row) throw new ApiError('NOT_FOUND', { reason: 'not_started' });
    return this.view(row, this.db.db);
  }

  async setLogo(userId: string, fileId: string | null): Promise<ProfessionalExtrasSelf> {
    return this.write(userId, 'logo', async (tx, row) => {
      if (fileId === row.logoFileId) return { has_logo: fileId !== null };
      if (fileId) {
        await checkProfileImage(tx, userId, fileId, { field: 'file_id', other: row.coverFileId });
      }
      await tx
        .update(schema.professionals)
        .set({ logoFileId: fileId, waitingLogoFileId: null })
        .where(eq(schema.professionals.id, row.id));
      if (row.waitingLogoFileId !== fileId) await dropWaitingFile(tx, row.waitingLogoFileId);
      // As the profile image: the replaced file has no other use, and J-15 removes it (D-P5-09).
      if (row.logoFileId) {
        await tx
          .update(schema.files)
          .set({ deletedAt: sql`now()` })
          .where(eq(schema.files.id, row.logoFileId));
      }
      return { has_logo: fileId !== null };
    });
  }

  /** The whole list. A kept item (sent with its id) keeps Tatva's check while its words stay. */
  async setQualifications(
    userId: string,
    items: QualificationInput[],
  ): Promise<ProfessionalExtrasSelf> {
    return this.write(userId, 'qualifications', async (tx, row) => {
      const q = schema.professionalQualifications;
      const held = new Map(
        (await tx.select().from(q).where(eq(q.professionalId, row.id))).map((r) => [r.id, r]),
      );
      const unknown: ValidationFieldIssue[] = items.flatMap((item, i) =>
        item.id && !held.has(item.id)
          ? [{ path: `items.${i}.id`, rule: 'unknown_qualification' }]
          : [],
      );
      if (unknown.length > 0) throw new ApiError('VALIDATION_FAILED', { fields: unknown });

      const kept = new Set(items.map((item) => item.id));
      const gone = [...held.keys()].filter((id) => !kept.has(id));
      if (gone.length > 0) await tx.delete(q).where(inArray(q.id, gone));
      let checksCleared = 0;
      for (const [sortOrder, item] of items.entries()) {
        const words = {
          kind: item.kind,
          title: item.title,
          institution: item.institution ?? null,
          year: item.year ?? null,
        };
        const before = item.id ? held.get(item.id)! : null;
        if (!before) {
          await tx.insert(q).values({ professionalId: row.id, ...words, sortOrder });
          continue;
        }
        const edited =
          before.kind !== words.kind ||
          before.title !== words.title ||
          before.institution !== words.institution ||
          before.year !== words.year;
        if (!edited && before.sortOrder === sortOrder) continue;
        // What staff checked is the words: new words are stated again, not checked (D-PM-08).
        const check = edited ? { checkedAt: null, checkedByStaffId: null } : {};
        if (edited && before.checkedAt) checksCleared += 1;
        await tx
          .update(q)
          .set({ ...words, sortOrder, ...check })
          .where(and(eq(q.id, before.id), eq(q.professionalId, row.id)));
      }
      return { qualification_count: items.length, checks_cleared: checksCleared };
    });
  }

  /** The whole list; each basis must suit a trade the professional holds (D-PM-09). */
  async setRates(userId: string, items: RateInput[]): Promise<ProfessionalExtrasSelf> {
    return this.write(userId, 'rates', async (tx, row) => {
      const allowed = new Set<string>(await this.rateBases(row, tx));
      const wrong: ValidationFieldIssue[] = items.flatMap((item, i) =>
        allowed.has(item.basis) ? [] : [{ path: `items.${i}.basis`, rule: 'basis_not_for_trade' }],
      );
      if (wrong.length > 0) throw new ApiError('VALIDATION_FAILED', { fields: wrong });
      const r = schema.professionalRates;
      await tx.delete(r).where(eq(r.professionalId, row.id));
      if (items.length > 0) {
        await tx.insert(r).values(
          items.map((item, sortOrder) => ({
            professionalId: row.id,
            basis: item.basis,
            amountMinPaise: item.amount_min_paise,
            amountMaxPaise: item.amount_max_paise ?? null,
            note: item.note ?? null,
            sortOrder,
          })),
        );
      }
      return { rate_count: items.length };
    });
  }

  private async write(
    userId: string,
    what: Action,
    change: (tx: Tx, row: ProRow) => Promise<Record<string, unknown>>,
  ): Promise<ProfessionalExtrasSelf> {
    return this.db.db.transaction(async (tx) => {
      const row = await this.professionals.requireRow(userId, tx, true);
      const after = await change(tx, row);
      const [touched] = await tx
        .update(schema.professionals)
        .set({ updatedAt: sql`now()` })
        .where(eq(schema.professionals.id, row.id))
        .returning();
      await this.audit.write(tx, {
        actor: { actorType: 'user', actorId: userId },
        action: `professional.${what}_update`,
        entityType: 'professional',
        entityId: row.id,
        after,
      });
      await this.professionals.edited(tx, row, ['other'], false);
      return this.view(touched!, tx);
    });
  }

  private async rateBases(row: ProRow, runner: DbHandle['db'] | Tx) {
    const trades = await this.professionals.heldCategories(row, runner);
    return rateBasesFor(trades.map((c) => c.slug));
  }

  private async view(row: ProRow, runner: DbHandle['db'] | Tx): Promise<ProfessionalExtrasSelf> {
    const q = schema.professionalQualifications;
    const r = schema.professionalRates;
    const qualifications = await runner
      .select()
      .from(q)
      .where(eq(q.professionalId, row.id))
      .orderBy(asc(q.sortOrder), asc(q.createdAt), asc(q.id));
    const rates = await runner
      .select()
      .from(r)
      .where(eq(r.professionalId, row.id))
      .orderBy(asc(r.sortOrder), asc(r.id));
    return {
      logo: row.logoFileId
        ? {
            file_id: row.logoFileId,
            url: await ownImageUrl(runner, this.storage, row.logoFileId),
          }
        : null,
      qualifications: qualifications.map((x) => ({
        id: x.id,
        kind: x.kind,
        title: x.title,
        institution: x.institution,
        year: x.year,
        checked: x.checkedAt !== null,
      })),
      rates: rates.map((x) => ({
        basis: x.basis,
        amount_min_paise: x.amountMinPaise,
        amount_max_paise: x.amountMaxPaise,
        note: x.note,
      })),
      rate_bases: await this.rateBases(row, runner),
    };
  }
}
