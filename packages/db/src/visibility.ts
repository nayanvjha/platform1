/**
 * The portfolio visibility rule as SQL text, for the worker and for the P8 public routes
 * (P6-PLAN §5, P6-N1). Its TypeScript twin is `apps/api/src/modules/portfolio/rules.ts`; one test
 * there runs both over the same fixtures so the two cannot drift.
 *
 * Railway has no public bucket (D-RW-03): nothing is copied anywhere on publish. Whoever serves
 * an image to a homeowner (P8) must check this rule at read time and then sign a link.
 *
 * Each function takes the table aliases used by the calling query and returns a boolean SQL
 * expression. Aliases are checked so the text can be spliced into a query safely.
 */

const ALIAS = /^[a-z_][a-z0-9_]{0,30}$/;

function alias(name: string): string {
  if (!ALIAS.test(name)) throw new Error(`visibility: bad SQL alias ${JSON.stringify(name)}`);
  return name;
}

/**
 * The owner is publicly visible (PROFILE-015): account neither suspended nor pending deletion,
 * verified, not taken out of the marketplace by staff (`listing_hidden_at`, 0200), and holding at
 * least one active category (primary or additional). Two EXISTS rather
 * than one with an OR inside, so each is an index lookup (P8.5-02: 68 ms to 13 ms at 10,000).
 * `pro` aliases `professionals`, `usr` aliases `users`.
 */
export function ownerPublicSql(pro = 'pr', usr = 'u'): string {
  const p = alias(pro);
  const u = alias(usr);
  return `(${u}.status NOT IN ('suspended', 'deletion_pending')
    AND ${p}.verification_status = 'verified'
    AND ${p}.listing_hidden_at IS NULL
    AND (EXISTS (SELECT 1 FROM categories vis_c
                 WHERE vis_c.status = 'active' AND vis_c.id = ${p}.primary_category_id)
      OR EXISTS (SELECT 1 FROM professional_categories vis_pc
                 JOIN categories vis_c2 ON vis_c2.id = vis_pc.category_id
                 WHERE vis_pc.professional_id = ${p}.id AND vis_c2.status = 'active'))
    AND ${proGateSql(p)})`;
}

/**
 * `features.mvx_pro_gate` (HZ-02 FR-3), read inside the query: an uncorrelated subquery, so
 * Postgres reads the settings row once per statement. Same row the API's gate reads.
 */
export const PRO_GATE_ON_SQL = `coalesce((SELECT (vis_g.value->>'enabled')::boolean
    FROM settings vis_g WHERE vis_g.key = 'features.mvx_pro_gate'), false)`;

/**
 * While the HZ-02 gate is on, a professional who misses the published minimum is not public
 * anywhere: directory, profile, ideas, related ideas, matches, Home rails, boards (FR-3). Before
 * 19 Dec only the directory and the profile page applied it, so ideas from a hidden profile
 * stayed in the feed and their maker link led to "no longer available" (RMX3782 walk). CASE fixes
 * the order: with the gate off the completeness subqueries never run.
 */
function proGateSql(pro: string): string {
  return `(CASE WHEN ${PRO_GATE_ON_SQL} THEN ${professionalCompleteSql(pro)} ELSE true END)`;
}

/**
 * A professional's public profile may be served (D-P7-18, DS §18): the profile row is not deleted,
 * the account is active, and the owner rule above holds (verified only, PROFILE-015). P8 answers
 * 404 for any professional this is false for. `pro` aliases `professionals`, `usr` aliases `users`.
 */
export function professionalPublicSql(pro = 'pr', usr = 'u'): string {
  const p = alias(pro);
  const u = alias(usr);
  return `(${p}.deleted_at IS NULL
    AND ${u}.status = 'active'
    AND ${ownerPublicSql(p, u)})`;
}

/**
 * A project is public: published, not deleted, not removed by Tatva, and its owner is public.
 * `project` aliases `portfolio_projects`.
 */
export function projectPublicSql(project = 'pp', pro = 'pr', usr = 'u'): string {
  const pp = alias(project);
  return `(${pp}.status = 'published'
    AND ${pp}.deleted_at IS NULL
    AND ${pp}.moderation_hidden_at IS NULL
    AND ${ownerPublicSql(pro, usr)})`;
}

/**
 * A ready image: its file is clean, metadata removed, approved by moderation (pending staff
 * review is not ready, D-RW-04) and not deleted, and the image is not hidden by staff.
 * `image` aliases `portfolio_images`, `file` aliases `files`.
 */
export function readyImageSql(image = 'pi', file = 'f'): string {
  const i = alias(image);
  const f = alias(file);
  return `(${f}.scan_status = 'clean'
    AND ${f}.exif_stripped
    AND ${f}.moderation_status = 'approved'
    AND ${f}.deleted_at IS NULL
    AND ${i}.moderation_hidden_at IS NULL)`;
}

/** An image a homeowner may see: ready, in a public project. */
export function imagePublicSql(
  image = 'pi',
  file = 'f',
  project = 'pp',
  pro = 'pr',
  usr = 'u',
): string {
  return `(${readyImageSql(image, file)} AND ${projectPublicSql(project, pro, usr)})`;
}

/**
 * HZ-02 directory gate: the profile meets the published minimum, the SQL twin of contracts
 * `profileMinimum` (headline 10 to 80 characters and about 80 to 400 after trimming, one service
 * area by locality or pincode, one budget band, one language, a cover or logo, and one published
 * project with at least 3 ready photos). A test in `apps/api/test/profile-gate.e2e.test.ts` runs
 * both over the same fixtures so the two cannot drift. Applied only while `mvx_pro_gate` is on;
 * `pro` aliases `professionals`.
 */
export function professionalCompleteSql(pro = 'pr'): string {
  return `(${Object.values(profileItemSql(pro)).join('\n    AND ')})`;
}

/**
 * Each item of the published minimum on its own, true when the profile has it, keyed by the
 * contracts `ProfileMinimumCode`. The gate above is all of them together, so the staff filter on a
 * missing item and the gate cannot drift. Read live: `profile_missing_items` holds the older
 * onboarding codes, which installed apps parse strictly, and is never written with these.
 */
export function profileItemSql(pro = 'pr') {
  const p = alias(pro);
  const len = (col: string) =>
    `char_length(regexp_replace(coalesce(${p}.${col}, ''), '^\\s+|\\s+$', '', 'g'))`;
  return {
    headline: `${len('headline')} BETWEEN 10 AND 80`,
    bio: `${len('bio')} BETWEEN 80 AND 400`,
    service_area: `(EXISTS (SELECT 1 FROM professional_localities cmp_l WHERE cmp_l.professional_id = ${p}.id)
      OR EXISTS (SELECT 1 FROM professional_pincodes cmp_pc WHERE cmp_pc.professional_id = ${p}.id))`,
    budget_band: `cardinality(${p}.budget_bands) > 0`,
    language: `cardinality(${p}.languages) > 0`,
    cover: `(${p}.cover_file_id IS NOT NULL OR ${p}.logo_file_id IS NOT NULL)`,
    project_photos: `EXISTS (SELECT 1 FROM portfolio_projects cmp_pp
                 WHERE cmp_pp.professional_id = ${p}.id AND cmp_pp.status = 'published'
                   AND cmp_pp.deleted_at IS NULL
                   AND (SELECT count(*) FROM portfolio_images cmp_pi
                          JOIN files cmp_f ON cmp_f.id = cmp_pi.file_id
                         WHERE cmp_pi.project_id = cmp_pp.id
                           AND ${readyImageSql('cmp_pi', 'cmp_f')}) >= 3)`,
  };
}

/**
 * How many ready images a professional has across non-deleted projects (D-P6-09, P6-Q5): the
 * `portfolio_images` completeness item clears at `limits.professional.min_onboarding_images`.
 * Pending staff review, held and removed photos do not count. A scalar subquery; `pro` aliases
 * `professionals`. The API and the worker (J-12 hook, staff decision hook) both use it.
 */
export function readyPortfolioImageCountSql(pro = 'pr'): string {
  const p = alias(pro);
  return `(SELECT count(*)::int
    FROM portfolio_images cnt_pi
    JOIN portfolio_projects cnt_pp ON cnt_pp.id = cnt_pi.project_id
    JOIN files cnt_f ON cnt_f.id = cnt_pi.file_id
    WHERE cnt_pp.professional_id = ${p}.id
      AND cnt_pp.deleted_at IS NULL
      AND ${readyImageSql('cnt_pi', 'cnt_f')})`;
}

/**
 * A category is listed publicly (D-P8-07, MVP-D-085): it is active and at least `minPublic`
 * publicly visible professionals hold it, as primary or additional category. Listing decides the
 * H-30 tiles, filter chips, zero-result suggestions and sitemap listing data; it never decides
 * whether a professional is visible (that stays `professionalPublicSql`). `minPublic` comes from
 * the `discovery.launch` setting. `category` aliases `categories`.
 */
export function categoryListedSql(category = 'c', minPublic = 1): string {
  const c = alias(category);
  if (!Number.isInteger(minPublic) || minPublic < 0) {
    throw new Error(`visibility: bad minPublic ${JSON.stringify(minPublic)}`);
  }
  // Stops at `minPublic` holders, primary and additional as separate branches (an additional
  // category equal to the primary one is counted once), so no category counts every profile
  // (P8.5-02).
  return `(${c}.status = 'active'
    AND (SELECT count(*) FROM (
          (SELECT lst_pr.id FROM professionals lst_pr
             JOIN users lst_u ON lst_u.id = lst_pr.user_id
            WHERE lst_pr.primary_category_id = ${c}.id
              AND ${professionalPublicSql('lst_pr', 'lst_u')})
          UNION ALL
          (SELECT lst_pr.id FROM professional_categories lst_pc
             JOIN professionals lst_pr ON lst_pr.id = lst_pc.professional_id
             JOIN users lst_u ON lst_u.id = lst_pr.user_id
            WHERE lst_pc.category_id = ${c}.id AND lst_pr.primary_category_id <> ${c}.id
              AND ${professionalPublicSql('lst_pr', 'lst_u')})
          LIMIT ${minPublic}) lst) >= ${minPublic})`;
}
