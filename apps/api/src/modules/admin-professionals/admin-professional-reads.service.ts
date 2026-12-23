import { randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  CLIENT_FEATURE,
  type AdminListingBlocker,
  type AdminProfessionalList,
  type AdminProfessionalRecord,
  type AdminProfessionalSearch,
  type AdminProfessionalStage,
  type AdminProfessionalSummary,
  type AdminQualification,
  type ProfessionalStandingResult,
  type ProfileMinimumCode,
} from '@tatva/contracts';
import { maskIndianPhone } from '@tatva/core';
import {
  professionalPublicSql,
  profileItemSql,
  readyImageSql,
  schema,
  type DbHandle,
} from '@tatva/db';
import { asc, desc, eq } from 'drizzle-orm';
import type { StaffActor } from '../../common/access/current-user.decorator';
import { AuditService } from '../../common/audit/audit.service';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { clientHasFeature } from '../../common/request-context';
import { decodeCursor, encodeCursor, inputHash } from '../../common/pagination/cursor';
import { ENV, type Env } from '../../config/env';
import { DB } from '../../infra/infra.module';
import { listingBlockers } from '../portfolio/rules';

const LIST_LIMIT = 25;
const HISTORY_LIMIT = 50;

const iso = (d: Date | string | null) => (d ? new Date(d).toISOString() : null);
/** `%` and `_` typed by staff are literal characters, not patterns. */
const likeLiteral = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

/** The published profile minimum, item by item (HZ-02). */
const MINIMUM_SQL: Readonly<Record<ProfileMinimumCode, string>> = profileItemSql('pr');
const MINIMUM_MISSING_SQL = `array_remove(ARRAY[${Object.entries(MINIMUM_SQL)
  .map(([code, has]) => `CASE WHEN ${has} THEN NULL ELSE '${code}' END`)
  .join(', ')}]::text[], NULL)`;

const LIVE = professionalPublicSql('pr', 'u');
/** Holds an active category, primary or additional: the same test as `ownerPublicSql`. */
const ACTIVE_CATEGORY = `(EXISTS (SELECT 1 FROM categories ac
    WHERE ac.status = 'active' AND ac.id = pr.primary_category_id)
  OR EXISTS (SELECT 1 FROM professional_categories apc JOIN categories ac2 ON ac2.id = apc.category_id
    WHERE apc.professional_id = pr.id AND ac2.status = 'active'))`;

/**
 * Each stage as one SQL question, used for the counts and for the filter, so a count and the list it
 * opens always agree. `pr` professionals, `u` users, `oc` the open case.
 */
const STAGE_SQL: Readonly<Record<AdminProfessionalStage, string>> = {
  incomplete: `pr.verification_status = 'not_started'`,
  pending: `(pr.verification_status = 'pending' AND oc.review_started_at IS NULL)`,
  under_review: `(pr.verification_status = 'pending' AND oc.review_started_at IS NOT NULL)`,
  corrections: `pr.verification_status = 'needs_more'`,
  approved: `pr.verification_status = 'verified'`,
  live: LIVE,
  hidden: `pr.listing_hidden_at IS NOT NULL`,
  rejected: `pr.verification_status = 'rejected'`,
  suspended: `(pr.verification_status = 'suspended' OR u.status = 'suspended')`,
};

/** The one stage a row shows: what staff would act on first. */
const ROW_STAGE_SQL = `CASE
  WHEN ${STAGE_SQL.suspended} THEN 'suspended'
  WHEN ${STAGE_SQL.rejected} THEN 'rejected'
  WHEN ${STAGE_SQL.corrections} THEN 'corrections'
  WHEN ${STAGE_SQL.under_review} THEN 'under_review'
  WHEN ${STAGE_SQL.pending} THEN 'pending'
  WHEN ${STAGE_SQL.incomplete} THEN 'incomplete'
  WHEN ${STAGE_SQL.hidden} THEN 'hidden'
  WHEN ${LIVE} THEN 'live'
  ELSE 'approved' END`;

/** Professionals with an account (not erased), and the case that waits for someone. */
const FROM_SQL = `professionals pr
  JOIN users u ON u.id = pr.user_id
  JOIN categories c ON c.id = pr.primary_category_id
  LEFT JOIN staff vs ON vs.id = pr.verification_suspended_by_staff_id
  LEFT JOIN staff hs ON hs.id = pr.listing_hidden_by_staff_id
  LEFT JOIN LATERAL (
    SELECT vc.id, vc.submitted_at, vc.review_started_at FROM verification_cases vc
     WHERE vc.professional_id = pr.id AND vc.status IN ('pending', 'needs_more')
     ORDER BY vc.submitted_at DESC LIMIT 1) oc ON true
 WHERE pr.deleted_at IS NULL`;

interface StandingRow {
  id: string;
  user_status: AdminProfessionalRecord['account_status'];
  verification_status: ProfessionalStandingResult['verification_status'];
  listing_hidden_at: Date | null;
  has_active_category: boolean;
  live: boolean;
}

interface ListRow {
  id: string;
  display_name: string;
  business_name: string | null;
  is_sample: boolean;
  created_at: Date;
  created_key: string;
  category_id: string;
  category_name: string;
  areas: string[];
  area_count: number;
  stage: AdminProfessionalStage;
  live: boolean;
  case_id: string | null;
  submitted_at: Date | null;
}

interface RecordRow extends StandingRow {
  user_id: string;
  slug: string;
  display_name: string;
  business_name: string | null;
  headline: string | null;
  bio: string | null;
  years_experience: number | null;
  team_size: number | null;
  phone: string | null;
  is_sample: boolean;
  created_at: Date;
  onboarding_completed_at: Date | null;
  profile_missing_items: string[];
  minimum_missing: ProfileMinimumCode[];
  verified_at: Date | null;
  verification_suspended_at: Date | null;
  verification_suspension_reason_code:
    NonNullable<AdminProfessionalRecord['verification_suspension']>['reason_code'] | null;
  verification_suspended_by_staff_id: string | null;
  verification_suspended_by: string | null;
  listing_hidden_by: string | null;
  coa_registration_no: string | null;
  coa_checked_at: Date | null;
  logo_file_id: string | null;
  category_id: string;
  category_name: string;
  stage: AdminProfessionalStage;
}

type Case = AdminProfessionalRecord['cases'][number];
type CaseRow = Pick<Case, 'id' | 'kind' | 'status' | 'decided_by' | 'decision_reason_code'> & {
  submitted_at: Date;
  review_started_at: Date | null;
  decided_at: Date | null;
};

interface HistoryRow {
  action: string;
  actor_type: 'user' | 'staff' | 'system';
  reason: string | null;
  created_at: Date;
  staff_name: string | null;
}

const blockersOf = (r: StandingRow): AdminListingBlocker[] =>
  listingBlockers({
    userStatus: r.user_status,
    verificationStatus: r.verification_status,
    listingHidden: r.listing_hidden_at !== null,
    hasActiveCategory: r.has_active_category,
  });

/**
 * The register's reads (build spec C). Counts and list rows hold names and stages only and are not
 * audited, like the verification queue; the record is audited before it is read. The phone is masked,
 * the GSTIN is not shown at all, and documents stay on the case page.
 */
@Injectable()
export class AdminProfessionalReads {
  private readonly cursorKey: Buffer;

  constructor(
    @Inject(DB) private readonly db: DbHandle,
    @Inject(ENV) env: Env,
    private readonly audit: AuditService,
  ) {
    // As the other list cursors (D-P9-42): deployed environments always set the key.
    this.cursorKey = env.DISCOVERY_CURSOR_KEY
      ? Buffer.from(env.DISCOVERY_CURSOR_KEY, 'base64')
      : randomBytes(32);
  }

  async summary(now = new Date()): Promise<AdminProfessionalSummary> {
    const columns = Object.entries(STAGE_SQL)
      .map(([stage, test]) => `count(*) FILTER (WHERE ${test})::int AS ${stage}`)
      .join(', ');
    const [row] = await this.db.sql.unsafe<Omit<AdminProfessionalSummary, 'generated_at'>[]>(
      `SELECT count(*)::int AS registered, ${columns} FROM ${FROM_SQL}`,
    );
    return { ...row!, generated_at: now.toISOString() };
  }

  async search(body: AdminProfessionalSearch): Promise<AdminProfessionalList> {
    const { sql } = this.db;
    const limit = body.limit ?? LIST_LIMIT;
    const name = body.name?.trim().toLowerCase() ?? null;
    const category = body.category_id ?? null;
    const locality = body.locality_id ?? null;
    const hash = inputHash({
      route: 'admin.professionals',
      name,
      stage: body.stage ?? null,
      category,
      locality,
      missing: body.missing ?? null,
    });
    const after = body.cursor ? decodeCursor(this.cursorKey, body.cursor, hash) : null;
    const afterAt = after ? String(after.k[0]) : null;
    const pattern = name ? `%${likeLiteral(name)}%` : null;
    const rows = await sql<ListRow[]>`
      SELECT pr.id, pr.display_name, pr.business_name, pr.is_sample, pr.created_at,
             pr.created_at::text AS created_key, c.id AS category_id, c.name AS category_name,
             (SELECT coalesce(array_agg(a.name), '{}') FROM (
               SELECT l.name FROM professional_localities pl JOIN localities l ON l.id = pl.locality_id
                WHERE pl.professional_id = pr.id ORDER BY l.name LIMIT 3) a) AS areas,
             (SELECT count(*)::int FROM professional_localities pl
               WHERE pl.professional_id = pr.id) AS area_count,
             ${sql.unsafe(ROW_STAGE_SQL)} AS stage, ${sql.unsafe(LIVE)} AS live,
             oc.id AS case_id, oc.submitted_at
        FROM ${sql.unsafe(FROM_SQL)}
         AND (${pattern}::text IS NULL OR pr.search_text LIKE ${pattern} OR lower(u.name) LIKE ${pattern})
         AND ${sql.unsafe(body.stage ? STAGE_SQL[body.stage] : 'true')}
         AND ${sql.unsafe(body.missing ? `NOT (${MINIMUM_SQL[body.missing]})` : 'true')}
         AND (${category}::uuid IS NULL OR pr.primary_category_id = ${category}::uuid
              OR EXISTS (SELECT 1 FROM professional_categories pc
                          WHERE pc.professional_id = pr.id AND pc.category_id = ${category}::uuid))
         AND (${locality}::uuid IS NULL
              OR EXISTS (SELECT 1 FROM professional_localities pl
                          WHERE pl.professional_id = pr.id AND pl.locality_id = ${locality}::uuid))
         AND (${afterAt}::timestamptz IS NULL
              OR (pr.created_at, pr.id) < (${afterAt}::timestamptz, ${after?.id ?? null}::uuid))
       ORDER BY pr.created_at DESC, pr.id DESC
       LIMIT ${limit + 1}`;
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
      data: page.map((r) => ({
        id: r.id,
        display_name: r.display_name,
        business_name: r.business_name,
        primary_category: { id: r.category_id, name: r.category_name },
        areas: r.areas,
        area_count: r.area_count,
        stage: r.stage,
        live: r.live,
        is_sample: r.is_sample,
        registered_at: iso(r.created_at)!,
        open_case: r.case_id ? { id: r.case_id, submitted_at: iso(r.submitted_at)! } : null,
      })),
      // The text form keeps microseconds: two rows of the same millisecond are never skipped.
      next_cursor:
        rows.length > limit && last
          ? encodeCursor(this.cursorKey, { k: [last.created_key], id: last.id }, hash)
          : null,
    };
  }

  /** Audited `professional.read_private` before anything else is read. */
  async record(staff: StaffActor, id: string, reason: string): Promise<AdminProfessionalRecord> {
    const { sql } = this.db;
    const [r] = await sql<RecordRow[]>`
      SELECT pr.id, pr.user_id, pr.slug, pr.display_name, pr.business_name, pr.headline, pr.bio,
             pr.years_experience, pr.team_size, u.phone, u.status AS user_status, pr.is_sample,
             pr.created_at, pr.onboarding_completed_at, pr.profile_missing_items,
             ${sql.unsafe(MINIMUM_MISSING_SQL)} AS minimum_missing,
             pr.verification_status, pr.verified_at, pr.verification_suspended_at,
             pr.verification_suspension_reason_code::text AS verification_suspension_reason_code,
             pr.verification_suspended_by_staff_id, vs.name AS verification_suspended_by,
             pr.listing_hidden_at, hs.name AS listing_hidden_by,
             pr.coa_registration_no, pr.coa_checked_at, pr.logo_file_id,
             c.id AS category_id, c.name AS category_name,
             ${sql.unsafe(ACTIVE_CATEGORY)} AS has_active_category,
             ${sql.unsafe(ROW_STAGE_SQL)} AS stage, ${sql.unsafe(LIVE)} AS live
        FROM ${sql.unsafe(FROM_SQL)} AND pr.id = ${id}`;
    if (!r) throw new ApiError('NOT_FOUND');
    await this.db.db.transaction((tx) =>
      this.audit.write(tx, {
        actor: { actorType: 'staff', actorId: staff.staffId, reason },
        action: 'professional.read_private',
        entityType: 'professional',
        entityId: r.id,
      }),
    );

    const named = sql<{ id: string; name: string; kind: string }[]>`
      SELECT c.id, c.name, 'category' AS kind FROM professional_categories pc
        JOIN categories c ON c.id = pc.category_id
       WHERE pc.professional_id = ${r.id} AND c.id <> ${r.category_id}
      UNION ALL
      SELECT s.id, s.name, 'service' FROM professional_services ps JOIN services s ON s.id = ps.service_id
       WHERE ps.professional_id = ${r.id}
      UNION ALL
      SELECT l.id, l.name, 'area' FROM professional_localities pl JOIN localities l ON l.id = pl.locality_id
       WHERE pl.professional_id = ${r.id}
       ORDER BY 3, 2`;
    const projects = sql<AdminProfessionalRecord['projects']>`
      SELECT pp.id, pp.title, pp.status, pp.moderation_hidden_at IS NOT NULL AS moderation_hidden,
             count(pi.id)::int AS photos,
             (count(pi.id) FILTER (WHERE ${sql.unsafe(readyImageSql('pi', 'f'))}))::int AS ready_photos
        FROM portfolio_projects pp
        LEFT JOIN portfolio_images pi ON pi.project_id = pp.id
        LEFT JOIN files f ON f.id = pi.file_id
       WHERE pp.professional_id = ${r.id} AND pp.deleted_at IS NULL
       GROUP BY pp.id ORDER BY pp.sort_order, pp.created_at`;
    const cases = sql<CaseRow[]>`
      SELECT vc.id, vc.kind, vc.status, vc.submitted_at, vc.review_started_at, vc.decided_at,
             s.name AS decided_by, vc.decision_reason_code
        FROM verification_cases vc LEFT JOIN staff s ON s.id = vc.decided_by_staff_id
       WHERE vc.professional_id = ${r.id} ORDER BY vc.submitted_at DESC`;
    const notes = sql<{ id: string; body: string; staff_name: string | null; created_at: Date }[]>`
      SELECT n.id, n.body, s.name AS staff_name, n.created_at
        FROM professional_notes n LEFT JOIN staff s ON s.id = n.staff_id
       WHERE n.professional_id = ${r.id} ORDER BY n.created_at DESC, n.id DESC`;
    const history = sql<HistoryRow[]>`
      SELECT a.action, a.actor_type, a.reason, a.created_at, s.name AS staff_name
        FROM audit_log a LEFT JOIN staff s ON a.actor_type = 'staff' AND s.id = a.actor_id
       WHERE ((a.entity_type = 'professional' AND a.entity_id = ${r.id})
           OR (a.entity_type = 'user' AND a.entity_id = ${r.user_id})
           OR (a.entity_type = 'verification_case' AND a.entity_id IN
                (SELECT vc.id FROM verification_cases vc WHERE vc.professional_id = ${r.id})))
         AND a.action NOT LIKE '%.read\\_%' AND a.action NOT LIKE '%.reveal%'
       ORDER BY a.created_at DESC, a.id DESC LIMIT ${HISTORY_LIMIT}`;
    const rates = this.db.db
      .select()
      .from(schema.professionalRates)
      .where(eq(schema.professionalRates.professionalId, r.id))
      .orderBy(asc(schema.professionalRates.sortOrder), asc(schema.professionalRates.id));
    const declarations = this.db.db
      .select()
      .from(schema.professionalDeclarations)
      .where(eq(schema.professionalDeclarations.professionalId, r.id))
      .orderBy(desc(schema.professionalDeclarations.acceptedAt));
    const [names, projectRows, caseRows, noteRows, historyRows, rateRows, declarationRows] =
      await Promise.all([named, projects, cases, notes, history, rates, declarations]);
    const qualifications = await this.qualifications(r.id);
    const of = (kind: string) =>
      names.filter((n) => n.kind === kind).map((n) => ({ id: n.id, name: n.name }));

    return {
      id: r.id,
      user_id: r.user_id,
      slug: r.slug,
      display_name: r.display_name,
      business_name: r.business_name,
      headline: r.headline,
      bio: r.bio,
      years_experience: r.years_experience,
      team_size: r.team_size,
      phone_masked: r.phone ? maskIndianPhone(r.phone) : null,
      account_status: r.user_status,
      is_sample: r.is_sample,
      registered_at: iso(r.created_at)!,
      onboarding_completed_at: iso(r.onboarding_completed_at),
      missing_items: r.profile_missing_items,
      ...(clientHasFeature(CLIENT_FEATURE.profileMinimum)
        ? { minimum_missing: r.minimum_missing }
        : {}),
      stage: r.stage,
      verification_status: r.verification_status,
      verified_at: iso(r.verified_at),
      verification_suspension:
        r.verification_suspended_at && r.verification_suspension_reason_code
          ? {
              at: iso(r.verification_suspended_at)!,
              reason_code: r.verification_suspension_reason_code,
              staff_name: r.verification_suspended_by,
              by_you: r.verification_suspended_by_staff_id === staff.staffId,
            }
          : null,
      listing: {
        live: r.live,
        blockers: blockersOf(r),
        hidden_at: iso(r.listing_hidden_at),
        hidden_by: r.listing_hidden_by,
      },
      primary_category: { id: r.category_id, name: r.category_name },
      additional_categories: of('category'),
      services: of('service'),
      areas: of('area'),
      coa_registration_no: r.coa_registration_no,
      coa_checked_at: iso(r.coa_checked_at),
      projects: projectRows.map((p) => ({
        id: p.id,
        title: p.title,
        status: p.status,
        photos: p.photos,
        ready_photos: p.ready_photos,
        moderation_hidden: p.moderation_hidden,
      })),
      cases: caseRows.map((c) => ({
        id: c.id,
        kind: c.kind,
        status: c.status,
        submitted_at: iso(c.submitted_at)!,
        review_started_at: iso(c.review_started_at),
        decided_at: iso(c.decided_at),
        decided_by: c.decided_by,
        decision_reason_code: c.decision_reason_code,
      })),
      logo_file_id: r.logo_file_id,
      qualifications,
      rates: rateRows.map((x) => ({
        basis: x.basis,
        amount_min_paise: x.amountMinPaise,
        amount_max_paise: x.amountMaxPaise,
        note: x.note,
      })),
      declarations: declarationRows.map((d) => ({
        version: d.version,
        accepted_at: d.acceptedAt.toISOString(),
        case_id: d.caseId,
      })),
      notes: noteRows.map((n) => ({
        id: n.id,
        body: n.body,
        staff_name: n.staff_name,
        created_at: iso(n.created_at)!,
      })),
      history: historyRows.map((h) => ({
        action: h.action,
        actor: h.actor_type === 'user' ? 'member' : h.actor_type,
        staff_name: h.staff_name,
        reason: h.reason,
        created_at: iso(h.created_at)!,
      })),
    };
  }

  /** The qualifications as staff see them, with who checked each and when. */
  async qualifications(
    professionalId: string,
    runner: DbHandle['db'] | Tx = this.db.db,
  ): Promise<AdminQualification[]> {
    const q = schema.professionalQualifications;
    const rows = await runner
      .select({ q, checkedBy: schema.staff.name })
      .from(q)
      .leftJoin(schema.staff, eq(schema.staff.id, q.checkedByStaffId))
      .where(eq(q.professionalId, professionalId))
      .orderBy(asc(q.sortOrder), asc(q.createdAt), asc(q.id));
    return rows.map(({ q: x, checkedBy }) => ({
      id: x.id,
      kind: x.kind,
      title: x.title,
      institution: x.institution,
      year: x.year,
      checked_at: iso(x.checkedAt),
      checked_by: checkedBy,
      updated_at: x.updatedAt.toISOString(),
    }));
  }

  /** Read back after a write, from the same rule the marketplace uses. */
  async standing(id: string): Promise<ProfessionalStandingResult> {
    const { sql } = this.db;
    const [r] = await sql<StandingRow[]>`
      SELECT pr.id, u.status AS user_status, pr.verification_status, pr.listing_hidden_at,
             ${sql.unsafe(ACTIVE_CATEGORY)} AS has_active_category, ${sql.unsafe(LIVE)} AS live
        FROM ${sql.unsafe(FROM_SQL)} AND pr.id = ${id}`;
    if (!r) throw new ApiError('NOT_FOUND');
    return {
      professional_id: r.id,
      verification_status: r.verification_status,
      listing_hidden_at: iso(r.listing_hidden_at),
      live: r.live,
      blockers: blockersOf(r),
    };
  }
}
