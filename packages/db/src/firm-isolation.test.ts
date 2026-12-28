import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTempDatabase } from './testing/temp-database';

/**
 * The isolation list. Every table that names a firm, or points at a table the row rules
 * hold, must be held by them too, or stand here with the reason it never holds a firm's data. A new
 * table fails this test until someone decides. `firms-apart.e2e.test.ts` in the API then proves the
 * reasons: after two firms have used every route, none of these tables points at a firm's row.
 */
const COMMUNITY = 'what a person or a professional publishes or keeps for themself';
const CATALOGUE = 'products and pictures Tatva staff or suppliers put in the catalogue';
const PERSONAL_AI =
  'a room picture run a person makes for their own home; no firm route starts one';
const CANVAS = 'mood boards and canvases, which belong to one person';
const RECORD = 'identity and rights papers of an account, never of a client job';
const NEVER_A_FIRMS: Record<string, string> = {
  ai_credit_calls: PERSONAL_AI,
  ai_preference_pairs: PERSONAL_AI,
  board_exports: CANVAS,
  board_items: CANVAS,
  boards: CANVAS,
  canvas_assist_runs: CANVAS,
  canvas_cutout_jobs: CANVAS,
  canvas_documents: CANVAS,
  canvas_elements: CANVAS,
  canvas_exports: CANVAS,
  catalogue_finish_maps: CATALOGUE,
  catalogue_ingest_images: CATALOGUE,
  catalogue_product_images: CATALOGUE,
  catalogue_source_permissions: CATALOGUE,
  catalogue_variant_assets: CATALOGUE,
  collections: COMMUNITY,
  concept_shop_views: PERSONAL_AI,
  content_licences: RECORD,
  credit_ledger: "the person's own credits: a run id and a number, nothing from the run",
  data_requests: RECORD,
  design_assets: CATALOGUE,
  design_projects: PERSONAL_AI,
  enquiry_project_share_items: 'a homeowner sharing their own home with a professional',
  file_colour_families: 'colours of published pictures',
  file_features: 'picture search, which indexes published pictures only',
  file_provenance: 'where a published or AI picture came from',
  file_tags: 'staff tags on published pictures',
  furniture_specs: PERSONAL_AI,
  home_projects: "a homeowner's own home",
  home_rooms: "a room of a homeowner's own home",
  library_assets: CATALOGUE,
  member_last_opened: 'the last marketplace job a person opened',
  portfolio_consents: 'a marketplace client allowing a portfolio to show the job',
  portfolio_images: COMMUNITY,
  portfolio_projects: COMMUNITY,
  pro_documents: RECORD,
  pro_quote_profiles: "a professional's own quote details; a firm's are on `firms`",
  professional_claims: RECORD,
  professional_review_edits: COMMUNITY,
  professionals: COMMUNITY,
  project_ai_selections: PERSONAL_AI,
  redesign_exports: PERSONAL_AI,
  redesign_versions: PERSONAL_AI,
  review_disputes: COMMUNITY,
  room_findings: PERSONAL_AI,
  room_photo_set_files: PERSONAL_AI,
  room_photo_sets: PERSONAL_AI,
  room_redesign_products: PERSONAL_AI,
  room_redesigns: PERSONAL_AI,
  studio_designs: CATALOGUE,
  supplier_enquiry_pictures: PERSONAL_AI,
  verification_documents: RECORD,
  workspace_edits: PERSONAL_AI,
  workspace_references: PERSONAL_AI,
  workspace_turns: PERSONAL_AI,
};

let t: Awaited<ReturnType<typeof createTempDatabase>>;
beforeAll(async () => {
  t = await createTempDatabase({ seed: false });
}, 60_000);
afterAll(async () => {
  await t?.drop();
});

describe('the isolation list', () => {
  it('has every table that names a firm or points at a ruled table, ruled or with a reason', async () => {
    const rows = await t.sql<{ name: string; names_firm: boolean }[]>`
      SELECT c.relname AS name, bool_or(a.attname = 'firm_id') AS names_firm
        FROM pg_class c
        JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
       WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND NOT c.relrowsecurity
         AND (a.attname = 'firm_id' OR EXISTS (
               SELECT 1 FROM pg_constraint k JOIN pg_class up ON up.oid = k.confrelid
                WHERE k.conrelid = c.oid AND k.contype = 'f' AND up.relrowsecurity))
       GROUP BY c.relname ORDER BY c.relname`;
    expect(rows.filter((r) => r.names_firm)).toEqual([]);
    expect(rows.map((r) => r.name)).toEqual(Object.keys(NEVER_A_FIRMS).sort());
  });

  it('forces the rules on every ruled table, for its owner too', async () => {
    const rows = await t.sql<{ name: string; policies: string[]; forced: boolean }[]>`
      SELECT c.relname AS name, c.relforcerowsecurity AS forced,
             array(SELECT p.polname::text FROM pg_policy p WHERE p.polrelid = c.oid) AS policies
        FROM pg_class c
       WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r' AND c.relrowsecurity`;
    expect(rows.length).toBeGreaterThanOrEqual(63);
    expect(rows.filter((r) => !r.forced || !r.policies.includes('firm_open'))).toEqual([]);
  });

  it('gives no service login a way past the rules', async () => {
    const roles = await t.sql`
      SELECT r.rolname FROM pg_roles r
       WHERE r.rolname IN ('tatva_app', 'tatva_admin', 'tatva_worker', 'tatva_ai', 'tatva_rules')
         AND (r.rolsuper OR r.rolbypassrls
              OR EXISTS (SELECT 1 FROM pg_class c WHERE c.relowner = r.oid AND c.relkind = 'r')
              OR (r.rolname <> 'tatva_rules' AND pg_has_role(r.oid, 'tatva_rules', 'MEMBER')))`;
    expect(roles.map((r) => String(r.rolname))).toEqual([]);
  });
});
