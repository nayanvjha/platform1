import { Inject, Injectable } from '@nestjs/common';
import {
  CATALOGUE_CATEGORY_LABEL,
  CATALOGUE_MATERIAL_LABEL,
  GenerationSpec,
  STYLE_SPECS,
  type AdminMatchReviewRequest,
  type AdminMatchReviews,
  type AdminMatchToReview,
  type ConceptSimilarReason,
} from '@tatva/contracts';
import type { DbHandle } from '@tatva/db';
import { sql } from 'drizzle-orm';
import type { StaffActor } from '../../common/access/current-user.decorator';
import { AuditService } from '../../common/audit/audit.service';
import { ApiError } from '../../common/errors/api-error';
import { DB } from '../../infra/infra.module';

/**
 * AI-09 (FR-10) with AI-11: the staff relevance review over `concept_shop_views`. It reads the ids
 * and reasons kept when "Shop the look" showed a product, never the member, the project's name or a
 * link to the picture. A concept the member deleted, alone or with its project, is not shown or counted.
 */
interface MatchRow {
  output_id: string;
  product_id: string;
  name: string;
  maker: string;
  styles: string[];
  materials: string[];
  category: string;
  reasons: ConceptSimilarReason[];
  file_id: string | null;
  held: boolean;
  spec: unknown;
  variant_index: number;
  shown_at: string;
}

const plain = (slug: string) => slug.charAt(0).toUpperCase() + slug.slice(1).replace(/[-_]/g, ' ');
const words = (labels: Readonly<Record<string, string>>, slug: string) =>
  labels[slug] ?? plain(slug);
const styleWords = (slug: string) =>
  STYLE_SPECS.find((s) => s.slug === slug)?.display_name ?? plain(slug);

/** The style and materials the concept was made with, from its stored directions. */
function conceptOf(row: MatchRow): AdminMatchToReview['concept'] {
  const parsed = GenerationSpec.safeParse(
    typeof row.spec === 'string' ? JSON.parse(row.spec) : row.spec,
  );
  const list = parsed.success ? parsed.data.directions : [];
  const d = list.find((x) => x.index === row.variant_index + 1) ?? list[row.variant_index];
  return {
    style: d?.style_slug ? styleWords(d.style_slug) : null,
    materials: (d?.materials ?? []).map((m) => words(CATALOGUE_MATERIAL_LABEL, m)),
  };
}

@Injectable()
export class AdminAiMatchReviewService {
  constructor(
    @Inject(DB) private readonly db: DbHandle,
    private readonly audit: AuditService,
  ) {}

  async read(staff: StaffActor): Promise<AdminMatchReviews> {
    const [row] = await this.db.sql<MatchRow[]>`
      SELECT v.output_id, v.product_id, p.name, m.name AS maker, p.styles, p.materials,
             v.category, v.reasons, f.id AS file_id,
             coalesce(f.moderation_status IN ('pending', 'flagged'), false) AS held,
             s.spec, o.variant_index::int AS variant_index,
             to_char(v.last_shown_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS shown_at
        FROM concept_shop_views v
        JOIN design_projects d ON d.id = v.project_id AND d.deleted_at IS NULL
        JOIN ai_run_outputs o ON o.id = v.output_id
        JOIN ai_runs r ON r.id = o.run_id AND r.deleted_at IS NULL
        LEFT JOIN workspace_specs s ON s.id = r.spec_id
        JOIN catalogue_products p ON p.id = v.product_id
        JOIN catalogue_makers m ON m.id = p.maker_id
        LEFT JOIN files f ON f.id = o.file_id AND f.deleted_at IS NULL AND f.scan_status = 'clean'
       WHERE NOT EXISTS (SELECT 1 FROM concept_shop_reviews x
                          WHERE x.output_id = v.output_id AND x.product_id = v.product_id
                            AND x.rater_staff_id = ${staff.staffId}::uuid)
       ORDER BY (SELECT count(*) FROM concept_shop_reviews x
                  WHERE x.output_id = v.output_id AND x.product_id = v.product_id),
                v.last_shown_at DESC, v.output_id, v.product_id
       LIMIT 1`;
    const [totals] = await this.db.sql<
      { shown: number; mine: number; reviewed: number; raters: number; n: number; yes: number }[]
    >`
      SELECT count(DISTINCT (v.output_id, v.product_id))::int AS shown,
             count(DISTINCT (v.output_id, v.product_id))
               FILTER (WHERE x.rater_staff_id = ${staff.staffId}::uuid)::int AS mine,
             count(DISTINCT (x.output_id, x.product_id))
               FILTER (WHERE x.output_id IS NOT NULL)::int AS reviewed,
             count(DISTINCT x.rater_staff_id)::int AS raters,
             count(x.rater_staff_id)::int AS n,
             (count(*) FILTER (WHERE x.is_similar))::int AS yes
        FROM concept_shop_views v
        JOIN design_projects d ON d.id = v.project_id AND d.deleted_at IS NULL
        JOIN ai_run_outputs o ON o.id = v.output_id
        JOIN ai_runs r ON r.id = o.run_id AND r.deleted_at IS NULL
        LEFT JOIN concept_shop_reviews x ON x.output_id = v.output_id AND x.product_id = v.product_id`;
    const byReason = await this.db.sql<{ reason: ConceptSimilarReason; n: number; yes: number }[]>`
      SELECT reason, count(*)::int AS n, (count(*) FILTER (WHERE x.is_similar))::int AS yes
        FROM concept_shop_reviews x
        JOIN concept_shop_views v ON v.output_id = x.output_id AND v.product_id = x.product_id
        JOIN design_projects d ON d.id = v.project_id AND d.deleted_at IS NULL
        JOIN ai_run_outputs o ON o.id = v.output_id
        JOIN ai_runs r ON r.id = o.run_id AND r.deleted_at IS NULL
        CROSS JOIN LATERAL unnest(v.reasons) AS reason
       GROUP BY reason ORDER BY reason`;
    const t = totals!;
    return {
      next: row
        ? {
            output_id: row.output_id,
            product: {
              id: row.product_id,
              name: row.name,
              maker: row.maker,
              styles: row.styles.map(styleWords),
              materials: row.materials.map((x) => words(CATALOGUE_MATERIAL_LABEL, x)),
            },
            item: words(CATALOGUE_CATEGORY_LABEL, row.category),
            concept: conceptOf(row),
            reasons: row.reasons,
            // The same rule as the private file read: Ops open held pictures, a super admin any.
            picture_file_id: staff.role === 'super_admin' || row.held ? row.file_id : null,
            shown_at: row.shown_at,
          }
        : null,
      left: t.shown - t.mine,
      totals: {
        shown: t.shown,
        reviewed: t.reviewed,
        raters: t.raters,
        ratings: t.n,
        similar: t.yes,
        similar_rate: t.n ? Math.round((t.yes / t.n) * 1000) / 1000 : null,
      },
      by_reason: byReason.map((r) => ({ reason: r.reason, ratings: r.n, similar: r.yes })),
    };
  }

  async review(staff: StaffActor, body: AdminMatchReviewRequest): Promise<{ output_id: string }> {
    return this.db.db.transaction(async (tx) => {
      const shown = await tx.execute(sql`
        SELECT 1 FROM concept_shop_views v
          JOIN design_projects d ON d.id = v.project_id AND d.deleted_at IS NULL
          JOIN ai_run_outputs o ON o.id = v.output_id
          JOIN ai_runs r ON r.id = o.run_id AND r.deleted_at IS NULL
         WHERE v.output_id = ${body.output_id}::uuid AND v.product_id = ${body.product_id}::uuid`);
      if (!shown[0]) throw new ApiError('NOT_FOUND');
      const rows = await tx.execute(sql`
        INSERT INTO concept_shop_reviews (output_id, product_id, rater_staff_id, is_similar)
        VALUES (${body.output_id}::uuid, ${body.product_id}::uuid, ${staff.staffId}::uuid, ${body.similar})
        ON CONFLICT (output_id, product_id, rater_staff_id) DO NOTHING
        RETURNING output_id`);
      if (!rows[0]) throw new ApiError('ALREADY_EXISTS');
      await this.audit.write(tx, {
        actor: { actorType: 'staff', actorId: staff.staffId, reason: 'Suggested product review' },
        action: 'ai.match_review',
        entityType: 'ai_run_outputs',
        entityId: body.output_id,
        after: { product_id: body.product_id, similar: body.similar },
      });
      return { output_id: body.output_id };
    });
  }
}
