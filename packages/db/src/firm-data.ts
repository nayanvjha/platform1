import type { Sql } from 'postgres';

/**
 * The one list of what is kept of a firm. Every table the row rules hold stands here once,
 * with why it is kept, who can reach it, for how long, how it leaves in an export and what a deletion
 * does to it. The export and the deletion report are made from this list, and a test compares it with
 * the database, so a new table is either on it or the test fails.
 */
export type FirmDataGroup =
  'firm' | 'clients' | 'jobs' | 'quotes' | 'rates' | 'plans' | 'site' | 'changes' | 'ai' | 'files';

export interface FirmDataTable {
  group: FirmDataGroup;
  /** What it is for, in words a firm's owner reads in the list that comes with an export. */
  what: string;
  /** What staff of the firm need to reach it, and nobody else (see `FIRM_ROLE_CAN`). */
  access: 'any staff' | 'staff who see jobs' | 'staff who see prices' | 'owner';
  /** How long it is kept while the firm exists. */
  kept: string;
  /** The column and table that lead to the firm; absent when the row names the firm itself. */
  via?: readonly [column: string, parent: string];
  /** Left out of an export, and why it is no use to the firm or unsafe outside Tatva. */
  omit?: Record<string, string>;
}

const FIRM = 'until the firm changes it or is deleted';
const RECORD = 'until the firm is deleted';
const SECRET = 'opens something, so it never leaves Tatva';
const INTERNAL = 'an address inside Tatva; the file itself is in the export';

const plan = (
  group: FirmDataGroup,
  what: string,
  more: Partial<FirmDataTable> = {},
): FirmDataTable => ({
  group,
  what,
  access: 'staff who see jobs',
  kept: RECORD,
  via: ['plan_id', 'home_plans'],
  ...more,
});
const job = (
  group: FirmDataGroup,
  what: string,
  more: Partial<FirmDataTable> = {},
): FirmDataTable => ({
  group,
  what,
  access: group === 'quotes' ? 'staff who see prices' : 'staff who see jobs',
  kept: RECORD,
  via: ['project_id', 'projects'],
  ...more,
});
const own = (
  group: FirmDataGroup,
  what: string,
  access: FirmDataTable['access'],
  kept = FIRM,
  more: Partial<FirmDataTable> = {},
): FirmDataTable => ({ group, what, access, kept, ...more });

export const FIRM_DATA: Record<string, FirmDataTable> = {
  firms: {
    ...own('firm', "The firm's name and the details printed on its quotes", 'any staff'),
    via: ['id', 'firms'],
  },
  firm_members: own('firm', 'Who works in the firm and their role', 'any staff', FIRM, {
    omit: { invited_phone_hash: SECRET },
  }),
  firm_permissions: own('firm', 'What the firm allowed or took back', 'owner', RECORD),
  firm_support_access: own('firm', 'When Tatva support looked in, and why', 'owner', RECORD),
  firm_exports: own('firm', "Copies made of the firm's data", 'owner', RECORD, {
    omit: { storage_key: INTERNAL },
  }),
  firm_deletions: own(
    'firm',
    "Requests to delete the firm's data",
    'owner',
    'ids, dates and counts stay as proof of the deletion',
  ),
  firm_clients: own(
    'clients',
    "The firm's private clients",
    'staff who see jobs',
    'until the firm removes the client; the name, contact and note are then erased',
  ),

  projects: own('jobs', 'Jobs', 'staff who see jobs', RECORD),
  project_events: job('jobs', 'What happened on a job'),
  project_milestones: job('jobs', 'Stages of a job'),
  project_milestone_date_changes: job('jobs', 'Changed dates of a stage', {
    via: ['milestone_id', 'project_milestones'],
  }),
  project_issues: job('jobs', 'Points to put right'),
  project_evidence: job('jobs', 'Photos and papers of a stage'),
  project_handover_lines: job('jobs', 'Checks at handover'),
  project_exports: job('jobs', 'Handover papers that were made'),
  professional_reviews: job('jobs', 'Reviews of a job'),
  review_requests: job('jobs', 'Links that asked for a review', { omit: { token_hash: SECRET } }),
  firm_job_approvals: own(
    'quotes',
    "Clients' agreements the firm recorded",
    'staff who see prices',
    RECORD,
  ),

  firm_timings: own('jobs', 'Tasks that were timed for the test', 'staff who see jobs', RECORD),
  firm_timing_events: job('jobs', 'Taps on that timer: start, pause, finish, corrections', {
    via: ['timing_id', 'firm_timings'],
  }),

  project_estimates: job('quotes', 'Quotes, every version'),
  project_estimate_lines: job('quotes', 'Lines of a quote'),
  project_estimate_milestones: job('quotes', 'Payment stages of a quote'),
  project_estimate_fee_options: job('quotes', 'Fee choices in a quote'),
  project_estimate_fee_choices: job('quotes', 'Fee choice that was made'),
  project_estimate_exports: job('quotes', 'PDFs made of a quote'),
  project_estimate_shares: job('quotes', 'Links to a quote for a client', {
    kept: 'the link ends on its own date; the record stays until the firm is deleted',
    omit: { token_hash: SECRET },
  }),
  lab_estimate_scopes: job('quotes', 'What a quote covers and leaves out'),
  firm_quote_counters: own(
    'quotes',
    'The last quote number of each year',
    'staff who see prices',
    RECORD,
  ),
  firm_quote_checks: job('quotes', 'Checks of a quote by a named person', {
    access: 'staff who see prices',
  }),
  firm_actuals: job('quotes', 'What the lines of a job cost, from bills and records', {
    access: 'staff who see prices',
  }),
  firm_proposals: own(
    'quotes',
    'What each proposal was made from: the plan, the pieces and their price',
    'staff who see prices',
    RECORD,
  ),
  firm_proposal_answers: job('quotes', "Clients' answers on a private link, as they typed them", {
    access: 'staff who see prices',
  }),
  firm_rate_books: own('rates', "Versions of the firm's own rates", 'staff who see prices', RECORD),
  firm_rate_rows: own('rates', "The firm's own rates", 'staff who see prices', RECORD),
  intelligence_rate_books: own(
    'rates',
    'Rates in the Tatva Intelligence workspace',
    'staff who see prices',
  ),
  intelligence_item_rates: own(
    'rates',
    'Rates set on a cost sheet, for one project or for all work',
    'staff who see prices',
    RECORD,
  ),
  intelligence_projects: own(
    'jobs',
    'Projects in the Tatva Intelligence workspace',
    'staff who see prices',
  ),
  intelligence_versions: own('jobs', 'Versions of those projects', 'staff who see prices', RECORD),

  home_plans: own('plans', 'Plans', 'staff who see jobs'),
  home_plan_versions: plan('plans', 'Every version of a plan: rooms, sizes, furniture'),
  plan_locks: plan('plans', 'Parts of a plan that may not change'),
  plan_members: plan('plans', 'People asked to see a plan', {
    omit: { invited_phone_hash: SECRET },
  }),
  plan_shares: plan('plans', 'Links to a plan', { omit: { token_hash: SECRET } }),
  plan_threads: plan('plans', 'Places on a plan with comments'),
  plan_comments: plan('plans', 'Comments on a plan', { via: ['thread_id', 'plan_threads'] }),
  plan_comment_reads: plan('plans', 'Who has read the comments'),
  plan_exports: plan('plans', 'Drawings made of a plan'),
  plan_quotes: plan('plans', 'Quotes linked to a plan'),
  plan_quote_acceptances: plan('plans', 'Answers to those quotes', {
    via: ['quote_id', 'plan_quotes'],
  }),
  plan_reviews: plan('plans', 'Reviews of a plan by a professional'),
  plan_review_comments: plan('plans', 'Remarks in a review', {
    via: ['review_id', 'plan_reviews'],
  }),
  plan_room_links: plan('plans', 'Rooms joined to a room design'),
  drawing_issues: plan('plans', 'Drawing sets that were issued'),
  drawing_issue_files: plan('plans', 'Files of a drawing set', {
    via: ['issue_id', 'drawing_issues'],
  }),
  execution_approvals: plan('plans', 'Approvals to build from a plan'),
  geometry_jobs: plan('plans', 'Solid models that were calculated'),
  spatial_captures: plan('plans', 'Measured rooms'),
  spec_items: plan('plans', 'Chosen materials'),
  spec_samples: plan('plans', 'Material samples'),
  validation_records: plan('plans', 'Results of the checks'),
  project_assets: plan('plans', 'Pictures and files kept with a plan'),
  site_visits: plan('site', 'Site visits'),
  site_measurements: plan('site', 'Sizes measured on site', { via: ['visit_id', 'site_visits'] }),
  site_measurement_photos: plan('site', 'Photos of those sizes', {
    via: ['measurement_id', 'site_measurements'],
  }),
  site_capture_measurements: plan('site', 'Sizes typed for a room'),
  site_capture_notes: plan('site', 'Notes on a room'),
  site_capture_photos: plan('site', 'Photos of a room'),

  ai_runs: own(
    'ai',
    'Requests to an AI provider: purpose, provider, permission, cost',
    'staff who see jobs',
    'cost and provider until the firm is deleted; the words and the answer are emptied after the days in `ai.firm_text_days`',
  ),
  ai_run_events: own('ai', 'Steps of a request', 'staff who see jobs', RECORD, {
    via: ['run_id', 'ai_runs'],
  }),
  ai_run_outputs: own(
    'ai',
    'Pictures that came back',
    'staff who see jobs',
    'unkept pictures go after the days in `ai.retention_days`',
    {
      via: ['run_id', 'ai_runs'],
    },
  ),
  files: own(
    'files',
    'Photos, drawings and PDFs',
    'staff who see jobs',
    'until removed or the firm is deleted',
    {
      omit: { storage_key: INTERNAL, variants: INTERNAL, variants_meta: INTERNAL },
    },
  ),
};

/**
 * The rows of one firm in a listed table, as a condition on `$1`. It names the firm itself, not only
 * what the row rules let through: a person's own rows are visible next to a firm's.
 */
export function firmRows(table: string): string {
  const t = FIRM_DATA[table];
  if (!t) throw new Error(`not on the list of firm data: ${table}`);
  if (table === 'firms') return 'id = $1::uuid';
  if (!t.via) return 'firm_id = $1::uuid';
  const [column, parent] = t.via;
  return `${column} IN (SELECT id FROM ${parent} WHERE ${firmRows(parent)})`;
}

/** How many rows of each listed table belong to the firm. Runs inside the firm's scope. */
export async function countFirmData(
  tx: Pick<Sql, 'unsafe'>,
  firmId: string,
): Promise<Record<string, number>> {
  const tables = Object.keys(FIRM_DATA);
  const parts = tables.map((t) => `(SELECT count(*)::int FROM ${t} WHERE ${firmRows(t)}) AS ${t}`);
  const [row] = await tx.unsafe<Record<string, number>[]>(`SELECT ${parts.join(', ')}`, [firmId]);
  return row!;
}

/** The same numbers as an owner reads them: what each is, leaving out what is empty. */
export function firmDataCounts(counts: Record<string, number>): { what: string; rows: number }[] {
  return Object.entries(FIRM_DATA)
    .map(([table, d]) => ({ what: d.what, rows: counts[table] ?? 0 }))
    .filter((c) => c.rows > 0);
}

/**
 * What must hold right before a firm's work goes to an AI provider: the permission that counts now,
 * the providers a person approved (`ai.firm_providers`, empty until then) and the names to take out.
 * The client must work for this firm, or no name is returned.
 */
export async function readFirmAiState(
  sql: Sql,
  firmId: string,
): Promise<{ permission: string | null; approved: string[]; names: string[] }> {
  const [row] = await sql<{ permission: string | null; approved: unknown; names: string[] }[]>`
    SELECT tatva_firm_permission(${firmId}, 'ai') AS permission, tatva_firm_names(${firmId}) AS names,
           (SELECT value FROM settings WHERE key = 'ai.firm_providers') AS approved`;
  // One client hands JSON over as text, the other as a value.
  const list: unknown =
    typeof row!.approved === 'string' ? JSON.parse(row!.approved) : row!.approved;
  return {
    permission: row!.permission,
    names: row!.names,
    approved: Array.isArray(list) ? list.filter((p) => typeof p === 'string') : [],
  };
}

/** The one firm a scope is for; null when it is a person's own work. */
export function firmOfScope(scope: { firmIds?: readonly string[] } | undefined): string | null {
  const ids = scope?.firmIds ?? [];
  if (ids.length > 1) throw new Error('an AI request is for one firm, not several');
  return ids[0] ?? null;
}
