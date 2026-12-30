import { DIRECTORY_RATING_MIN_REVIEWS } from '@tatva/contracts';
import {
  cardMedianReplySql,
  professionalCompleteSql,
  professionalPublicSql,
  projectPublicSql,
} from '@tatva/db';
import type { PendingQuery, Row, Sql } from 'postgres';
import type { CursorPosition } from '../../common/pagination/cursor';

/**
 * The one discovery query (P8-PLAN §5, D-P8-09): the public scope, the structured filters, the
 * optional text match and the published ordering rule (DISCOVERY-004), shared by
 * `GET /professionals`, `POST /professionals/search`, the H-10 rail and the sitemap order. It
 * returns positions (id and sort tuple); the caller loads card fields for those ids.
 *
 * Ordering, every key ascending so one row comparison continues a page (DISCOVERY-006):
 *   k0 category tier: 0 when the requested category is the professional's primary category,
 *      1 when it is an additional one, 0 for everyone when no category applies;
 *   k1 the negated match score when text is present (0 otherwise);
 *   k2 completeness: cardinality(profile_missing_items), fewer first;
 *   k3 the negated epoch of last_portfolio_published_at, nulls last (a large finite value);
 *   then the id.
 * Nothing else sorts: no paid placement, engagement, reply time or verification age.
 */

/** pg_trgm thresholds from `settings.discovery.search` (DISCOVERY-002). */
export interface TextMatch {
  /** Normalised text (contracts `normaliseSearchText`). */
  q: string;
  similarity: number;
  wordSimilarity: number;
}

export interface DiscoveryFilter {
  categoryId: string | null;
  localityIds: readonly string[];
  yearsMin: number | null;
  text: TextMatch | null;
  /**
   * The signed-in member reading, so a block either way hides each from the other (SAFETY-003,
   * D-P10-14). Null or absent for guests, the web and the sitemap.
   */
  viewerId?: string | null;
  /**
   * HZ-02 directory gate (`mvx_pro_gate`): only profiles meeting the published minimum
   * (`professionalCompleteSql`). Absent or false keeps the old scope.
   */
  completeOnly?: boolean;
  /** INT-03: only professionals who work in an area of one of these cities. */
  citySlugs?: readonly string[] | null;
  /**
   * HZ-06 directory v2 hard filters (`POST /professionals/directory` only). They exclude and never
   * rank; absent keeps the old scope, so the older routes are unchanged.
   */
  v2?: DirectoryFilterV2;
}

export interface DirectoryFilterV2 {
  budgetBand: string | null;
  languages: readonly string[];
  styleIds: readonly string[];
  /** Seconds; only profiles whose card shows a median (10 or more measured replies). */
  respondsWithinS: number | null;
  pincode: string | null;
  /** Null while reviews are off or not asked. */
  minRating: number | null;
  includeNew: boolean;
  /**
   * "Match my saved ideas": the member whose own saves order profiles inside the same trade tier
   * and text score. It never adds or removes anyone. Null keeps the published four keys.
   */
  matchUserId: string | null;
}

export interface Position extends CursorPosition {
  k: number[];
}

/**
 * The member's saved ideas (board items on their own boards) whose project shares a style with one
 * of this professional's public projects. `pr` and `u` are the outer professional and user.
 */
export function savedMatchSql(sql: Sql, userId: string): Fragment {
  return sql`
    (SELECT count(DISTINCT bi.id)::int
       FROM boards b
       JOIN board_items bi ON bi.board_id = b.id AND bi.kind = 'idea'
       JOIN portfolio_images si ON si.id = bi.portfolio_image_id
       JOIN portfolio_project_styles saved ON saved.project_id = si.project_id
      WHERE b.owner_user_id = ${userId}::uuid AND b.deleted_at IS NULL
        AND saved.style_id IN (
          SELECT own.style_id FROM portfolio_project_styles own
            JOIN portfolio_projects mpp ON mpp.id = own.project_id
           WHERE mpp.professional_id = pr.id AND ${sql.unsafe(projectPublicSql('mpp', 'pr', 'u'))}))`;
}

type Fragment = PendingQuery<Row[]>;

/**
 * k3 for a professional who never published: after every real negated epoch. A finite number,
 * because JSON (the cursor) has no Infinity.
 */
const NEVER_PUBLISHED = 1e15;

/**
 * Active taxonomy rows whose name is similar to the text, with their similarity, and `cand`: the
 * professionals the text can select. Names come through the trigram index with `<%`, which is
 * `word_similarity(text, search_text) >= pg_trgm.word_similarity_threshold`; the caller sets that
 * threshold from `settings.discovery.search` for the transaction (`setTextThresholds`, D-P8-53).
 * Only these candidates are scored and ordered, so a search never scores every profile.
 */
function taxonomyMatches(sql: Sql, text: TextMatch): Fragment {
  return sql`
    cat_m AS (
      SELECT c.id, similarity(lower(c.name), ${text.q}) AS s FROM categories c
      WHERE c.status = 'active' AND similarity(lower(c.name), ${text.q}) >= ${text.similarity}),
    svc_m AS (
      SELECT sv.id, similarity(lower(sv.name), ${text.q}) AS s FROM services sv
      WHERE sv.active AND similarity(lower(sv.name), ${text.q}) >= ${text.similarity}),
    loc_m AS (
      SELECT l.id, similarity(lower(l.name), ${text.q}) AS s FROM localities l
      WHERE l.active AND similarity(lower(l.name), ${text.q}) >= ${text.similarity}),
    cand AS (
      SELECT np.id FROM professionals np WHERE ${text.q} <% np.search_text
      UNION SELECT cp.id FROM professionals cp WHERE cp.primary_category_id IN (SELECT id FROM cat_m)
      UNION SELECT mc.professional_id FROM professional_categories mc JOIN cat_m m ON m.id = mc.category_id
      UNION SELECT ms.professional_id FROM professional_services ms JOIN svc_m m ON m.id = ms.service_id
      UNION SELECT ml.professional_id FROM professional_localities ml JOIN loc_m m ON m.id = ml.locality_id)`;
}

/** Sets the pg_trgm thresholds for this transaction, so `<%` matches the settings (D-P8-53). */
export async function setTextThresholds(sql: Sql, text: TextMatch): Promise<void> {
  await sql`SELECT set_config('pg_trgm.word_similarity_threshold', ${String(text.wordSimilarity)}, true),
                   set_config('pg_trgm.similarity_threshold', ${String(text.similarity)}, true)`;
}

/** Added to k0 for a sample: 0 and 1 are real holders of the trade, 2 and 3 are samples. */
export const SAMPLE_TIER = 2;

/**
 * The rows the filter selects, with their sort keys (k0 to k3). INT-03 orders the same scope its
 * own way, so "who may appear" has one definition.
 */
export function scoped(sql: Sql, f: DiscoveryFilter): Fragment {
  const holds = (category: Fragment) => sql`(
    pr.primary_category_id = ${category}
    OR EXISTS (SELECT 1 FROM professional_categories hc
               WHERE hc.professional_id = pr.id AND hc.category_id = ${category}))`;
  const holder =
    f.categoryId === null
      ? sql`0`
      : sql`CASE WHEN pr.primary_category_id = ${f.categoryId}::uuid THEN 0 ELSE 1 END`;
  // A labelled sample cannot answer, so it comes after every real professional the filter selects.
  const tier = sql`(${holder} + CASE WHEN pr.is_sample THEN ${SAMPLE_TIER}::int ELSE 0 END)`;
  const t = f.text;
  const score = t
    ? sql`GREATEST(
        word_similarity(${t.q}, pr.search_text),
        coalesce((SELECT max(m.s) FROM cat_m m
                  WHERE m.id = pr.primary_category_id
                     OR m.id IN (SELECT category_id FROM professional_categories
                                 WHERE professional_id = pr.id)), 0),
        coalesce((SELECT max(m.s) FROM svc_m m JOIN professional_services ps
                    ON ps.service_id = m.id AND ps.professional_id = pr.id), 0),
        coalesce((SELECT max(m.s) FROM loc_m m JOIN professional_localities pl
                    ON pl.locality_id = m.id AND pl.professional_id = pr.id), 0))`
    : sql`0`;
  const textFilter = t ? sql`AND pr.id IN (SELECT id FROM cand)` : sql``;
  const matchUser = f.v2?.matchUserId;
  return sql`
    SELECT pr.id,
           ${matchUser ? sql`(-${savedMatchSql(sql, matchUser)})` : sql`0`}::int AS km,
           ${tier}::int AS k0,
           (-(${score}))::float8 AS k1,
           cardinality(pr.profile_missing_items)::int AS k2,
           coalesce(-extract(epoch FROM pr.last_portfolio_published_at)::float8,
                    ${NEVER_PUBLISHED}::float8) AS k3
    FROM professionals pr
    JOIN users u ON u.id = pr.user_id
    WHERE ${sql.unsafe(professionalPublicSql('pr', 'u'))}
      ${f.completeOnly ? sql`AND ${sql.unsafe(professionalCompleteSql('pr'))}` : sql``}
      ${f.categoryId === null ? sql`` : sql`AND ${holds(sql`${f.categoryId}::uuid`)}`}
      ${
        f.localityIds.length === 0
          ? sql``
          : sql`AND EXISTS (SELECT 1 FROM professional_localities fl
                            WHERE fl.professional_id = pr.id
                              AND fl.locality_id = ANY(${f.localityIds as string[]}::uuid[]))`
      }
      ${f.yearsMin === null ? sql`` : sql`AND pr.years_experience >= ${f.yearsMin}`}
      ${
        f.citySlugs
          ? sql`AND EXISTS (SELECT 1 FROM professional_localities cl
                              JOIN localities loc ON loc.id = cl.locality_id
                             WHERE cl.professional_id = pr.id AND loc.active
                               AND loc.city_slug = ANY(${f.citySlugs as string[]}::text[]))`
          : sql``
      }
      ${f.v2 ? v2Filters(sql, f.v2) : sql``}
      ${
        f.viewerId
          ? sql`AND NOT EXISTS (SELECT 1 FROM blocks bk_a WHERE bk_a.blocker_user_id = ${f.viewerId}::uuid
                                                         AND bk_a.blocked_user_id = pr.user_id)
                AND NOT EXISTS (SELECT 1 FROM blocks bk_b WHERE bk_b.blocker_user_id = pr.user_id
                                                         AND bk_b.blocked_user_id = ${f.viewerId}::uuid)`
          : sql``
      }
      ${textFilter}`;
}

/** HZ-06 hard filters: each one present narrows the scope; none of them changes the order. */
function v2Filters(sql: Sql, v: DirectoryFilterV2): Fragment {
  return sql`
      ${v.budgetBand === null ? sql`` : sql`AND ${v.budgetBand}::text = ANY(pr.budget_bands)`}
      ${v.languages.length === 0 ? sql`` : sql`AND pr.languages && ${v.languages as string[]}::text[]`}
      ${
        v.styleIds.length === 0
          ? sql``
          : sql`AND EXISTS (SELECT 1 FROM professional_styles fs
                            WHERE fs.professional_id = pr.id
                              AND fs.style_id = ANY(${v.styleIds as string[]}::uuid[]))`
      }
      ${
        v.respondsWithinS === null
          ? sql``
          : // HZ-10: the same figure the card shows; no figure, no match.
            sql`AND (${sql.unsafe(cardMedianReplySql('pr'))}) <= ${v.respondsWithinS}`
      }
      ${
        v.pincode === null
          ? sql``
          : sql`AND EXISTS (SELECT 1 FROM professional_pincodes fp
                            WHERE fp.professional_id = pr.id AND fp.pincode = ${v.pincode})`
      }
      ${
        v.minRating === null
          ? sql``
          : sql`AND (EXISTS (SELECT 1 FROM professional_review_stats fr
                              WHERE fr.professional_id = pr.id
                                AND fr.review_count >= ${DIRECTORY_RATING_MIN_REVIEWS}
                                AND fr.rating_avg >= ${v.minRating}::numeric)
                ${
                  v.includeNew
                    ? sql`OR NOT EXISTS (SELECT 1 FROM professional_review_stats fn
                                          WHERE fn.professional_id = pr.id
                                            AND fn.review_count >= ${DIRECTORY_RATING_MIN_REVIEWS})`
                    : sql``
                })`
      }`;
}

function withText(sql: Sql, f: DiscoveryFilter, body: Fragment): Fragment {
  return f.text ? sql`WITH ${taxonomyMatches(sql, f.text)} ${body}` : body;
}

/**
 * One page of positions after `after` (exclusive), in the published order. Asks for one more
 * row than `limit` so the caller knows whether a next page exists. On the first page `total` is
 * the whole match count, from a window over the same scan, so the first page reads once.
 */
export async function pagePositions(
  sql: Sql,
  f: DiscoveryFilter,
  after: CursorPosition | null,
  limit: number,
): Promise<{ positions: Position[]; total: number | null }> {
  // With saved matching the cursor carries the fifth key, placed after trade tier and text score.
  const matching = !!f.v2?.matchUserId;
  const order = matching
    ? sql`t.k0, t.k1, t.km, t.k2, t.k3, t.id`
    : sql`t.k0, t.k1, t.k2, t.k3, t.id`;
  const k = (i: number) => after!.k[i] as number;
  const continueAfter = !after
    ? sql``
    : matching
      ? sql`WHERE (${order}) >
              (${k(0)}::int, ${k(1)}::float8, ${k(4)}::int, ${k(2)}::int, ${k(3)}::float8,
               ${after.id}::uuid)`
      : sql`WHERE (${order}) >
              (${k(0)}::int, ${k(1)}::float8, ${k(2)}::int, ${k(3)}::float8, ${after.id}::uuid)`;
  const total = after ? sql`NULL::int` : sql`(count(*) OVER ())::int`;
  const rows = await withText(
    sql,
    f,
    sql`SELECT t.id, t.k0, t.k1, t.km, t.k2, t.k3, ${total} AS total FROM (${scoped(sql, f)}) t
        ${continueAfter}
        ORDER BY ${order}
        LIMIT ${limit + 1}`,
  );
  return {
    positions: rows.map((r) => ({
      id: r.id as string,
      k: [
        Number(r.k0),
        Number(r.k1),
        Number(r.k2),
        Number(r.k3),
        ...(matching ? [Number(r.km)] : []),
      ],
    })),
    total: after ? null : rows.length > 0 ? Number(rows[0]!.total) : 0,
  };
}

/** How many professionals the filter selects (the live count, `count_only`). */
export async function countMatches(sql: Sql, f: DiscoveryFilter): Promise<number> {
  const [row] = await withText(sql, f, sql`SELECT count(*)::int AS n FROM (${scoped(sql, f)}) t`);
  return Number(row?.n ?? 0);
}
