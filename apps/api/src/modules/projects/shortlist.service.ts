import { Inject, Injectable } from '@nestjs/common';
import {
  CLIENT_FEATURE,
  SHORTLIST_CLAIM_LABELS,
  SHORTLIST_COMPARE_MAX,
  SHORTLIST_COMPARE_MIN,
  SHORTLIST_LIMIT,
  ShortlistClaimLabel,
  ShortlistCompareQuery,
  type ShortlistCompare,
  type ShortlistCompareColumn,
  type ShortlistEntry,
  type ShortlistFaces,
  type ShortlistList,
  type ShortlistPut,
} from '@tatva/contracts';
import {
  type DbHandle,
  blockedBetweenSql,
  cardMedianReplySql,
  professionalPublicSql,
} from '@tatva/db';
import type { Storage } from '@tatva/storage';
import { sql } from 'drizzle-orm';
import type { UserActor } from '../../common/access/current-user.decorator';
import type { Tx } from '../../common/database/transaction';
import { ApiError } from '../../common/errors/api-error';
import { clientHasFeature } from '../../common/request-context';
import { DB, STORAGE } from '../../infra/infra.module';
import { loadCards } from '../discovery/cards';
import { FeatureFlagsService } from '../settings/feature-flags.service';
import { projectAccess, projectRoleCan } from './project-access';
import { cardAverage } from '../reviews/aggregate';

const iso = (v: string | Date) => new Date(v).toISOString().replace(/\.\d{3}Z$/, '.000Z');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface EntryRow {
  professional_id: string;
  note: string | null;
  added_at: string | Date;
  available: boolean;
  slug: string | null;
  display_name: string | null;
  business_name: string | null;
  trade: string | null;
}

/**
 * HZ-08 FR-1: a new project takes the professionals its owner saved while they had none, oldest
 * first, inside the transaction that makes the project. One who is hidden, gone or blocked (either
 * way) stays in Saved. The caller checks the switches.
 */
export async function takeSavedProfessionals(tx: Tx, me: string, projectId: string): Promise<void> {
  await tx.execute(sql`
    WITH taken AS (
      DELETE FROM saved_professionals s
       USING professionals pr, users pu
       WHERE s.user_id = ${me} AND pr.id = s.professional_id AND pu.id = pr.user_id
         AND ${sql.raw(professionalPublicSql('pr', 'pu'))}
         AND NOT ${sql.raw(blockedBetweenSql('s.user_id', 'pr.user_id'))}
      RETURNING s.professional_id, s.created_at
    )
    INSERT INTO project_shortlist (home_project_id, professional_id, added_by_user_id, created_at)
    SELECT ${projectId}, professional_id, ${me}, created_at FROM taken`);
}

/**
 * HZ-08: the shortlist of professionals on a project and a facts-only compare. Every route answers
 * 404 while `mvx_shortlist` is off and FEATURE_OFF while the project spine is off. The list is the
 * household's: owner, editor, commenter and viewer read it; the professional role and strangers get
 * the same PROJECT_NOT_FOUND. Edit rights write, and notes go only to members with edit rights.
 *
 * Privacy (FR-8): a professional is never told who shortlisted them. A professional who is hidden,
 * suspended, gone or blocked (either way) shows as not available in the list and the compare: the
 * entry and its note stay, the facts do not.
 */
@Injectable()
export class ShortlistService {
  constructor(
    @Inject(DB) private readonly handle: DbHandle,
    @Inject(STORAGE) private readonly storage: Storage,
    private readonly features: FeatureFlagsService,
  ) {}

  private async assertOn(): Promise<void> {
    if (!(await this.features.isOn('mvx_shortlist'))) throw new ApiError('NOT_FOUND');
    if (!(await this.features.isOn('project_spine'))) throw new ApiError('FEATURE_OFF');
  }

  /** The one access check for every shortlist route. */
  private async access(
    runner: Parameters<typeof projectAccess>[0],
    actor: UserActor,
    projectId: string,
    need: 'view' | 'edit',
    opts?: { lock?: boolean },
  ) {
    const head = await projectAccess(runner, actor.userId, projectId, need, opts);
    if (head.role === 'professional') throw new ApiError('PROJECT_NOT_FOUND');
    return head;
  }

  private entryOf(r: EntryRow, notes: boolean): ShortlistEntry {
    return {
      professional_id: r.professional_id,
      available: r.available,
      slug: r.available ? r.slug : null,
      display_name: r.available ? r.display_name : null,
      business_name: r.available ? r.business_name : null,
      trade: r.available ? r.trade : null,
      note: notes ? r.note : null,
      added_at: iso(r.added_at),
    };
  }

  async list(actor: UserActor, projectId: string): Promise<ShortlistList> {
    await this.assertOn();
    const head = await this.access(this.handle.db, actor, projectId, 'view');
    const canEdit = projectRoleCan(head.role, 'edit');
    const rows = (await this.handle.db.execute(sql`
      SELECT s.professional_id, s.note, s.created_at AS added_at,
             (${sql.raw(professionalPublicSql('pr', 'pu'))}
               AND NOT ${sql.raw(blockedBetweenSql('viewer.id', 'pu.id'))}) AS available,
             pr.slug, pr.display_name, pr.business_name,
             (SELECT c.name FROM categories c WHERE c.id = pr.primary_category_id) AS trade
        FROM project_shortlist s
        JOIN professionals pr ON pr.id = s.professional_id
        JOIN users pu ON pu.id = pr.user_id
        JOIN (SELECT ${actor.userId}::uuid AS id) viewer ON true
       WHERE s.home_project_id = ${projectId}
       ORDER BY s.created_at, s.professional_id`)) as unknown as EntryRow[];
    return {
      entries: rows.map((r) => this.entryOf(r, canEdit)),
      limit: SHORTLIST_LIMIT,
      can_edit: canEdit,
    };
  }

  /** FR-1: what the member keeps while they have no project for it. Only theirs, ever. */
  async saved(actor: UserActor): Promise<ShortlistList> {
    await this.assertOn();
    const rows = (await this.handle.db.execute(sql`
      SELECT s.professional_id, NULL AS note, s.created_at AS added_at,
             (${sql.raw(professionalPublicSql('pr', 'pu'))}
               AND NOT ${sql.raw(blockedBetweenSql('viewer.id', 'pu.id'))}) AS available,
             pr.slug, pr.display_name, pr.business_name,
             (SELECT c.name FROM categories c WHERE c.id = pr.primary_category_id) AS trade
        FROM saved_professionals s
        JOIN professionals pr ON pr.id = s.professional_id
        JOIN users pu ON pu.id = pr.user_id
        JOIN (SELECT ${actor.userId}::uuid AS id) viewer ON true
       WHERE s.user_id = ${actor.userId}
       ORDER BY s.created_at, s.professional_id`)) as unknown as EntryRow[];
    return {
      entries: rows.map((r) => this.entryOf(r, false)),
      limit: SHORTLIST_LIMIT,
      can_edit: true,
    };
  }

  /** Section 6: the photo and rating of who is on the list now, for anyone who may read it. */
  async faces(actor: UserActor, projectId: string): Promise<ShortlistFaces> {
    return this.facesOf(actor, (await this.list(actor, projectId)).entries);
  }

  async savedFaces(actor: UserActor): Promise<ShortlistFaces> {
    return this.facesOf(actor, (await this.saved(actor)).entries);
  }

  /** The same cover and the same held-back average as a card in the directory. */
  private async facesOf(actor: UserActor, entries: ShortlistEntry[]): Promise<ShortlistFaces> {
    const ids = entries.filter((e) => e.available).map((e) => e.professional_id);
    if (ids.length === 0) return { faces: [] };
    const [cards, reviewsOn, stats] = await Promise.all([
      loadCards(this.handle.sql, this.storage, ids, actor.userId),
      this.features.isOn('mvx_reviews'),
      this.handle.sql<{ professional_id: string; review_count: number; avg: number | null }[]>`
        SELECT professional_id, review_count, rating_avg::float8 AS avg
          FROM professional_review_stats WHERE professional_id = ANY(${ids}::uuid[])`,
    ]);
    const card = new Map(cards.map((c) => [c.id, c]));
    const samples = clientHasFeature(CLIENT_FEATURE.shortlistSample);
    const stat = new Map(stats.map((s) => [s.professional_id, s]));
    return {
      faces: ids.map((id) => {
        const s = stat.get(id);
        return {
          professional_id: id,
          photo: card.get(id)?.cover ?? null,
          rating_avg: reviewsOn ? cardAverage(s?.review_count, s?.avg) : null,
          review_count: reviewsOn ? (s?.review_count ?? 0) : null,
          ...(samples ? { is_sample: card.get(id)?.is_sample ?? false } : {}),
        };
      }),
    };
  }

  async save(actor: UserActor, professionalId: string): Promise<ShortlistList> {
    await this.assertOn();
    await this.handle.db.transaction(async (tx) => {
      // The member's own row lock serialises two saves, so the limit cannot be passed.
      await tx.execute(sql`SELECT 1 FROM users WHERE id = ${actor.userId} FOR NO KEY UPDATE`);
      const [pro] = (await tx.execute(sql`
        SELECT pr.id FROM professionals pr
          JOIN users pu ON pu.id = pr.user_id
          JOIN (SELECT ${actor.userId}::uuid AS id) viewer ON true
         WHERE pr.id = ${professionalId} AND ${sql.raw(professionalPublicSql('pr', 'pu'))}
           AND NOT ${sql.raw(blockedBetweenSql('viewer.id', 'pr.user_id'))}`)) as unknown as {
        id: string;
      }[];
      if (!pro) throw new ApiError('NOT_FOUND');
      const [count] = (await tx.execute(sql`
        SELECT count(*)::int AS n FROM saved_professionals
         WHERE user_id = ${actor.userId} AND professional_id <> ${professionalId}`)) as unknown as {
        n: number;
      }[];
      if ((count?.n ?? 0) >= SHORTLIST_LIMIT)
        throw new ApiError('LIMIT_REACHED', { limit: SHORTLIST_LIMIT, reason: 'shortlist_full' });
      await tx.execute(sql`
        INSERT INTO saved_professionals (user_id, professional_id)
        VALUES (${actor.userId}, ${professionalId}) ON CONFLICT DO NOTHING`);
    });
    return this.saved(actor);
  }

  async unsave(actor: UserActor, professionalId: string): Promise<void> {
    await this.assertOn();
    await this.handle.db.execute(sql`
      DELETE FROM saved_professionals
       WHERE user_id = ${actor.userId} AND professional_id = ${professionalId}`);
  }

  /** Adds the professional, or changes the note of one already there. Returns the whole list. */
  async put(
    actor: UserActor,
    projectId: string,
    professionalId: string,
    body: ShortlistPut,
  ): Promise<ShortlistList> {
    await this.assertOn();
    await this.handle.db.transaction(async (tx) => {
      // The project row lock serialises two members adding at once, so the limit cannot be passed.
      await this.access(tx, actor, projectId, 'edit', { lock: true });
      const [existing] = (await tx.execute(sql`
        SELECT 1 AS one FROM project_shortlist
         WHERE home_project_id = ${projectId} AND professional_id = ${professionalId}`)) as unknown as {
        one: number;
      }[];
      if (existing) {
        if (body.note !== undefined) {
          // The same words sent again keep their author.
          await tx.execute(sql`
            UPDATE project_shortlist
               SET note = ${body.note}, updated_at = now(),
                   note_author_user_id = CASE
                     WHEN ${body.note}::text IS NULL THEN NULL
                     WHEN note = ${body.note}::text AND note_author_user_id IS NOT NULL
                       THEN note_author_user_id
                     ELSE ${actor.userId}::uuid END
             WHERE home_project_id = ${projectId} AND professional_id = ${professionalId}`);
        }
        return;
      }
      // Not public, or blocked either way: the same plain 404 (the answer never says who blocked whom).
      const [pro] = (await tx.execute(sql`
        SELECT pr.id FROM professionals pr
          JOIN users pu ON pu.id = pr.user_id
          JOIN (SELECT ${actor.userId}::uuid AS id) viewer ON true
         WHERE pr.id = ${professionalId} AND ${sql.raw(professionalPublicSql('pr', 'pu'))}
           AND NOT ${sql.raw(blockedBetweenSql('viewer.id', 'pr.user_id'))}`)) as unknown as {
        id: string;
      }[];
      if (!pro) throw new ApiError('NOT_FOUND');
      const [count] = (await tx.execute(
        sql`SELECT count(*)::int AS n FROM project_shortlist WHERE home_project_id = ${projectId}`,
      )) as unknown as { n: number }[];
      if ((count?.n ?? 0) >= SHORTLIST_LIMIT)
        throw new ApiError('LIMIT_REACHED', { limit: SHORTLIST_LIMIT, reason: 'shortlist_full' });
      await tx.execute(sql`
        INSERT INTO project_shortlist
          (home_project_id, professional_id, added_by_user_id, note, note_author_user_id)
        VALUES (${projectId}, ${professionalId}, ${actor.userId}, ${body.note ?? null},
                ${body.note == null ? null : actor.userId})`);
    });
    return this.list(actor, projectId);
  }

  async remove(actor: UserActor, projectId: string, professionalId: string): Promise<void> {
    await this.assertOn();
    await this.access(this.handle.db, actor, projectId, 'edit');
    await this.handle.db.execute(sql`
      DELETE FROM project_shortlist
       WHERE home_project_id = ${projectId} AND professional_id = ${professionalId}`);
  }

  /** The facts table for two or three shortlisted professionals, in the order asked. */
  async compare(
    actor: UserActor,
    projectId: string,
    query: ShortlistCompareQuery,
  ): Promise<ShortlistCompare> {
    await this.assertOn();
    const head = await this.access(this.handle.db, actor, projectId, 'view');
    const canEdit = projectRoleCan(head.role, 'edit');
    const [reviewsOn, claimsOn] = await Promise.all([
      this.features.isOn('mvx_reviews'),
      this.features.isOn('mvx_pro_claims'),
    ]);
    const ids = [
      ...new Set(
        query.ids
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    ];
    if (
      ids.length < SHORTLIST_COMPARE_MIN ||
      ids.length > SHORTLIST_COMPARE_MAX ||
      !ids.every((i) => UUID.test(i))
    )
      throw new ApiError('VALIDATION_FAILED', {
        fields: [{ path: 'ids', rule: 'two_or_three_ids' }],
      });
    const list = sql.join(
      ids.map((i) => sql`${i}::uuid`),
      sql`, `,
    );
    const rows = (await this.handle.db.execute(sql`
      SELECT s.professional_id, s.note,
             (${sql.raw(professionalPublicSql('pr', 'pu'))}
               AND NOT ${sql.raw(blockedBetweenSql('viewer.id', 'pu.id'))}) AS available,
             pr.slug, pr.display_name, pr.business_name,
             (SELECT c.name FROM categories c WHERE c.id = pr.primary_category_id) AS trade,
             COALESCE((SELECT array_agg(l.name ORDER BY l.sort_order, l.name)
                         FROM professional_localities pl JOIN localities l ON l.id = pl.locality_id
                        WHERE pl.professional_id = pr.id AND l.active), '{}') AS areas,
             pr.budget_bands, pr.languages, pr.years_experience::int AS years_experience,
             ${sql.raw(cardMedianReplySql('pr'))} AS first_reply_median_s,
             COALESCE((SELECT array_agg(DISTINCT pc.kind)
                         FROM professional_claims pc
                        WHERE pc.professional_id = pr.id AND pc.state = 'verified'), '{}') AS claim_kinds,
             (SELECT count(*)::int FROM portfolio_projects pp
               WHERE pp.professional_id = pr.id AND pp.status = 'published'
                 AND pp.deleted_at IS NULL) AS published_projects,
             (SELECT rs.review_count FROM professional_review_stats rs
               WHERE rs.professional_id = pr.id) AS review_count,
             (SELECT rs.rating_avg::float8 FROM professional_review_stats rs
               WHERE rs.professional_id = pr.id) AS rating_avg,
             (SELECT r.amount_min_paise::float8 FROM professional_rates r
               WHERE r.professional_id = pr.id
               ORDER BY r.amount_min_paise, r.sort_order LIMIT 1) AS price_from_paise,
             (SELECT r.basis FROM professional_rates r WHERE r.professional_id = pr.id
               ORDER BY r.amount_min_paise, r.sort_order LIMIT 1) AS price_basis,
             (SELECT count(*)::int FROM projects j
               WHERE j.professional_id = pr.id
                 AND j.status IN ('handover', 'closed')) AS completed_jobs
        FROM project_shortlist s
        JOIN professionals pr ON pr.id = s.professional_id
        JOIN users pu ON pu.id = pr.user_id
        JOIN (SELECT ${actor.userId}::uuid AS id) viewer ON true
       WHERE s.home_project_id = ${projectId} AND s.professional_id IN (${list})`)) as unknown as (EntryRow & {
      areas: string[];
      budget_bands: string[];
      languages: string[];
      years_experience: number | null;
      first_reply_median_s: number | null;
      claim_kinds: string[];
      published_projects: number;
      review_count: number | null;
      rating_avg: number | null;
      price_from_paise: number | null;
      price_basis: string | null;
      completed_jobs: number;
    })[];
    const byId = new Map(rows.map((r) => [r.professional_id, r]));
    if (ids.some((i) => !byId.has(i))) throw new ApiError('NOT_FOUND');
    const order = Object.keys(SHORTLIST_CLAIM_LABELS);
    const columns: ShortlistCompareColumn[] = ids.map((i) => {
      const r = byId.get(i)!;
      if (!r.available)
        return {
          professional_id: i,
          available: false,
          slug: null,
          display_name: null,
          business_name: null,
          trade: null,
          areas: [],
          budget_bands: [],
          languages: [],
          years_experience: null,
          first_reply_median_s: null,
          verified_claims: [],
          published_projects: 0,
          completed_jobs: 0,
          rating_avg: null,
          review_count: null,
          price_from_paise: null,
          price_basis: null,
          note: canEdit ? r.note : null,
        };
      return {
        professional_id: i,
        available: true,
        slug: r.slug,
        display_name: r.display_name,
        business_name: r.business_name,
        trade: r.trade,
        areas: r.areas,
        budget_bands: r.budget_bands,
        languages: r.languages,
        years_experience: r.years_experience,
        // The card's own figure and minimum (`cardMedianReplySql`).
        first_reply_median_s: r.first_reply_median_s,
        verified_claims: order
          .filter((k) => claimsOn && r.claim_kinds.includes(k))
          .map((k) =>
            ShortlistClaimLabel.parse(
              SHORTLIST_CLAIM_LABELS[k as keyof typeof SHORTLIST_CLAIM_LABELS],
            ),
          ),
        published_projects: r.published_projects,
        completed_jobs: r.completed_jobs,
        // Ratings are public only while reviews are on; 0 reviews is stated, never a zero score.
        rating_avg: reviewsOn ? cardAverage(r.review_count, r.rating_avg) : null,
        review_count: reviewsOn ? (r.review_count ?? 0) : null,
        price_from_paise: r.price_from_paise,
        price_basis: r.price_basis,
        note: canEdit ? r.note : null,
      };
    });
    return { columns, can_edit: canEdit };
  }
}
