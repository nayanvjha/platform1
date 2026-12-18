import { Inject, Injectable } from '@nestjs/common';
import type {
  ProBudgetBand,
  RegistrationState,
  SetAreas,
  SetPreferences,
  TravelLimitKm,
  WorkLanguage,
} from '@tatva/contracts';
import { type DbHandle, schema } from '@tatva/db';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { AuditService } from '../../common/audit/audit.service';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';
import { SETTING } from '../settings/keys';
import { SettingsService } from '../settings/settings.service';
import { ProfessionalsService } from './professionals.service';
import {
  areaIssues,
  nextRegistrationStep,
  registrationMissing,
  styleIssues,
} from './registration-rules';

type ProRow = typeof schema.professionals.$inferSelect;
type Runner = DbHandle['db'] | Tx;

/**
 * HZ-01 registration v2 (TATVA-MVP-EXPERIENCE): areas by locality or pincode with a travel limit,
 * budget bands, working languages and up to five styles. Own row only, resolved from the session;
 * every write locks the row, recomputes `profile_missing_items` and writes an audit row that holds
 * counts, never the values typed. 404 while `features.mvx_pro_registration_v2` is off, so older apps
 * and the current steps are untouched.
 */
@Injectable()
export class ProfessionalRegistrationService {
  constructor(
    @Inject(DB) private readonly db: DbHandle,
    private readonly professionals: ProfessionalsService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
  ) {}

  async assertOn(): Promise<void> {
    const s = SETTING.mvxProRegistrationV2Features;
    if (!(await this.settings.get(s.key, s.schema)).enabled) throw new ApiError('NOT_FOUND');
  }

  async get(userId: string): Promise<RegistrationState> {
    await this.assertOn();
    const row = await this.professionals.row(userId);
    if (!row) throw new ApiError('NOT_FOUND', { reason: 'not_started' });
    return this.view(row, this.db.db);
  }

  async setAreas(userId: string, body: SetAreas): Promise<RegistrationState> {
    await this.assertOn();
    const issues = areaIssues(body.locality_ids, body.pincodes);
    if (issues.length > 0) throw new ApiError('VALIDATION_FAILED', { fields: issues });
    return this.db.db.transaction(async (tx) => {
      const row = await this.professionals.requireRow(userId, tx, true);
      if (body.locality_ids.length > 0) {
        const found = await tx
          .select({ id: schema.localities.id })
          .from(schema.localities)
          .where(
            and(
              inArray(schema.localities.id, body.locality_ids),
              eq(schema.localities.active, true),
            ),
          );
        if (found.length !== body.locality_ids.length) {
          throw new ApiError('CATEGORY_INACTIVE', { reason: 'locality_inactive' });
        }
      }
      await tx
        .delete(schema.professionalLocalities)
        .where(eq(schema.professionalLocalities.professionalId, row.id));
      if (body.locality_ids.length > 0) {
        await tx
          .insert(schema.professionalLocalities)
          .values(body.locality_ids.map((localityId) => ({ professionalId: row.id, localityId })));
      }
      await tx
        .delete(schema.professionalPincodes)
        .where(eq(schema.professionalPincodes.professionalId, row.id));
      if (body.pincodes.length > 0) {
        await tx
          .insert(schema.professionalPincodes)
          .values(body.pincodes.map((pincode) => ({ professionalId: row.id, pincode })));
      }
      await tx
        .update(schema.professionals)
        .set({
          travelLimitKm: body.travel_limit_km,
          remoteOk: body.remote_ok,
          updatedAt: new Date(),
        })
        .where(eq(schema.professionals.id, row.id));
      await this.professionals.refreshMissing(row.id, tx);
      await this.audit.write(tx, {
        actor: { actorType: 'user', actorId: userId },
        action: 'professional.areas_update',
        entityType: 'professional',
        entityId: row.id,
        after: {
          locality_count: body.locality_ids.length,
          pincode_count: body.pincodes.length,
          travel_limit_set: body.travel_limit_km !== null,
          remote_ok: body.remote_ok,
        },
      });
      await this.professionals.edited(tx, row, ['localities'], false);
      return this.view(await this.professionals.requireRow(userId, tx), tx);
    });
  }

  async setPreferences(userId: string, body: SetPreferences): Promise<RegistrationState> {
    await this.assertOn();
    const issues = styleIssues(body.style_ids);
    if (issues.length > 0) throw new ApiError('VALIDATION_FAILED', { fields: issues });
    return this.db.db.transaction(async (tx) => {
      const row = await this.professionals.requireRow(userId, tx, true);
      if (body.style_ids.length > 0) {
        const found = await tx
          .select({ id: schema.styles.id })
          .from(schema.styles)
          .where(
            and(inArray(schema.styles.id, body.style_ids), eq(schema.styles.status, 'active')),
          );
        if (found.length !== body.style_ids.length) {
          throw new ApiError('VALIDATION_FAILED', {
            fields: [{ path: 'style_ids', rule: 'unknown_style' }],
          });
        }
      }
      await tx
        .update(schema.professionals)
        .set({
          budgetBands: [...new Set(body.budget_bands)],
          languages: [...new Set(body.languages)],
          updatedAt: new Date(),
        })
        .where(eq(schema.professionals.id, row.id));
      await tx
        .delete(schema.professionalStyles)
        .where(eq(schema.professionalStyles.professionalId, row.id));
      if (body.style_ids.length > 0) {
        await tx
          .insert(schema.professionalStyles)
          .values(body.style_ids.map((styleId) => ({ professionalId: row.id, styleId })));
      }
      await this.professionals.refreshMissing(row.id, tx);
      await this.audit.write(tx, {
        actor: { actorType: 'user', actorId: userId },
        action: 'professional.preferences_update',
        entityType: 'professional',
        entityId: row.id,
        after: {
          budget_band_count: body.budget_bands.length,
          language_count: body.languages.length,
          style_count: body.style_ids.length,
        },
      });
      return this.view(await this.professionals.requireRow(userId, tx), tx);
    });
  }

  private async view(row: ProRow, runner: Runner): Promise<RegistrationState> {
    const [categories, localities, pincodes, styles] = await Promise.all([
      this.professionals.heldCategories(row, runner),
      runner
        .select({ id: schema.professionalLocalities.localityId })
        .from(schema.professionalLocalities)
        .where(eq(schema.professionalLocalities.professionalId, row.id)),
      runner
        .select({ pincode: schema.professionalPincodes.pincode })
        .from(schema.professionalPincodes)
        .where(eq(schema.professionalPincodes.professionalId, row.id))
        .orderBy(asc(schema.professionalPincodes.pincode)),
      runner
        .select({ id: schema.professionalStyles.styleId })
        .from(schema.professionalStyles)
        .where(eq(schema.professionalStyles.professionalId, row.id)),
    ]);
    const facts = {
      hasPrimary: categories.some((c) => c.id === row.primaryCategoryId && c.status === 'active'),
      areas: localities.length + pincodes.length,
      bands: row.budgetBands.length,
      languages: row.languages.length,
      stepsSeen: row.onboardingCompletedAt ? ['styles', 'business', 'listing_rule'] : [],
    };
    const missing = registrationMissing(facts);
    return {
      status: missing.length === 0 && row.onboardingCompletedAt ? 'complete' : 'draft',
      primary_category_id: row.primaryCategoryId,
      additional_category_ids: categories
        .filter((c) => c.id !== row.primaryCategoryId)
        .map((c) => c.id),
      locality_ids: localities.map((l) => l.id),
      pincodes: pincodes.map((p) => p.pincode),
      travel_limit_km: (row.travelLimitKm as TravelLimitKm | null) ?? null,
      remote_ok: row.remoteOk,
      budget_bands: row.budgetBands as ProBudgetBand[],
      languages: row.languages as WorkLanguage[],
      style_ids: styles.map((s) => s.id),
      registration_number_requested: categories.some((c) => c.requiresRegistration !== null),
      next_step: nextRegistrationStep(facts),
      missing,
    };
  }
}
