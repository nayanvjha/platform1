/**
 * Staff console pages that had no answer in the stub: Credits, Queues, Tatva AI spend, the rulebook,
 * knowledge, feature status, suppliers and one job record. TEST FIXTURES only: every name, figure and
 * date here is invented, and nothing is a Tatva price, rule or supplier. The shapes are checked
 * against the contracts in `src/app/console/stub-console.test.ts`.
 */
type Json = Record<string, unknown>;

const uid = (n: number) => `00000000-0000-4000-8000-00000c05${String(n).padStart(4, '0')}`;
const T = (day: number, hour = 6) =>
  `2026-11-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00.000Z`;

export const SAMPLE_JOB = uid(1);
export const SAMPLE_SUPPLIER = uid(201);
export const SAMPLE_MEMBER = uid(101);

// Credits ---------------------------------------------------------------------------------------
const price = (capability: string, credits: number, provisional: boolean) => ({
  capability,
  credits,
  provisional,
  basis: provisional ? 'Sample basis: a guess for the test' : 'Sample basis: ten test runs',
  updated_at: T(10),
});
const prices = {
  data: [
    price('room_redesign', 3, true),
    price('room_edit', 2, true),
    price('design_brief', 1, false),
    price('moodboard', 1, false),
    price('plan_render', 4, true),
  ],
};
const entry = (n: number, kind: string, amount: number, after: number, reason: string | null) => ({
  id: uid(110 + n),
  kind,
  amount,
  balance_after: after,
  capability: kind === 'charge' ? 'room_redesign' : null,
  ai_run_id: null,
  reason,
  created_at: T(10 + n),
});
const memberCredits = {
  balance: { balance: 14, held: 3, available: 11, enabled: true, prices: { room_redesign: 3 } },
  ledger: {
    data: [
      entry(3, 'charge', -3, 14, null),
      entry(2, 'grant', 12, 17, 'Sample reason: a test grant'),
      entry(1, 'starter', 5, 5, null),
    ],
    next_cursor: null,
  },
};

// Queues ----------------------------------------------------------------------------------------
const queue = (name: string, over: Json = {}) => ({
  name,
  waiting: 0,
  active: 0,
  delayed: 0,
  failed: 0,
  oldest_waiting_s: null,
  failed_recent: [],
  ...over,
});
const queues = {
  available: true,
  checked_at: T(20),
  queues: [
    queue('sample-images', { waiting: 4, active: 2, oldest_waiting_s: 95 }),
    queue('sample-designs', {
      waiting: 11,
      active: 1,
      delayed: 2,
      failed: 2,
      oldest_waiting_s: 1500,
      failed_recent: [
        {
          job: 'sample-render',
          attempts: 3,
          error_class: 'SampleTimeoutError',
          ids: { run_id: uid(301) },
          failed_at: T(20, 5),
        },
        {
          job: 'sample-resize',
          attempts: 1,
          error_class: 'SampleFileError',
          ids: {},
          failed_at: T(20, 4),
        },
      ],
    }),
    queue('sample-messages'),
  ],
};
const jobFailures = {
  enabled: true,
  data: [
    {
      id: uid(311),
      queue: 'sample-designs',
      job_name: 'sample-render',
      job_id: 'sample-job-1',
      attempts: 3,
      error_class: 'SampleTimeoutError',
      error_code: 'SAMPLE_TIMEOUT',
      object_ref: { run_id: uid(301) },
      status: 'open',
      created_at: T(20, 5),
      handled_at: null,
    },
    {
      id: uid(312),
      queue: 'sample-images',
      job_name: 'sample-resize',
      job_id: 'sample-job-2',
      attempts: 5,
      error_class: 'SampleFileError',
      error_code: null,
      object_ref: {},
      status: 'open',
      created_at: T(19, 5),
      handled_at: null,
    },
  ],
};
const geometryWindow = (window: '1h' | '24h', times: number) => ({
  window,
  queued: 1,
  running: 1,
  done: 9 * times,
  failed: times,
  cancelled: 0,
  timed_out: times - 1,
  failure_rate: 0.1,
  p95_wall_ms: 4200,
  p95_queue_wait_ms: 12_000,
});
const geometry = {
  windows: [geometryWindow('1h', 1), geometryWindow('24h', 4)],
  error_codes_24h: [{ error_code: 'SAMPLE_TIMEOUT', n: 3 }],
  executors_24h: [{ executor_id: 'sample-engine', executor_version: '0.0.1', runs: 40 }],
  part_model_month: { runs: 12, failed: 1, repair_events: 2 },
  envelope: {
    envelope_paise: 100_000,
    spent_paise: 20_000,
    reserved_paise: 5_000,
    used_ratio: 0.25,
  },
  checked_at: T(20),
};

// Tatva AI spend --------------------------------------------------------------------------------
const spendRow = (capability: string, runs: number, failed: number, spent: number) => ({
  capability,
  runs,
  done: runs - failed,
  failed,
  spent_paise: spent,
  credits_charged: runs - failed,
  data_left_india: 0,
});
const spend = {
  month_start: '2026-11-01',
  envelope_paise: 100_000,
  reserved_paise: 5_000,
  spent_paise: 20_000,
  by_capability: [
    spendRow('room_redesign', 20, 2, 15_000),
    spendRow('room_edit', 8, 0, 4_000),
    spendRow('design_brief', 10, 1, 1_000),
  ],
  basis: 'Sample figures for the test stub.',
};

// Rulebook and knowledge ------------------------------------------------------------------------
const rule = (id: string, version: number, over: Json = {}) => ({
  id,
  version,
  domain: 'interior',
  kind: 'constraint',
  title: 'Sample clearance beside a bed',
  description: 'An invented rule for the test stub.',
  intended_behaviour: 'The sample check warns when the gap is smaller.',
  value: { value_mm: 111, preferred_mm: 222 },
  applies_to: { room: 'sample' },
  source: 'Sample source, not a real standard',
  basis: 'assumption',
  confidence: 'low',
  status: 'active',
  source_kind: 'seed',
  approved_by: null,
  approved_at: null,
  approver_note: null,
  updated_at: T(12),
  tests: [
    {
      id: uid(400 + version),
      case: { gap_mm: 100 },
      expected: { result: 'warn' },
      last_result: 'pass',
      last_run_at: T(12),
    },
  ],
  ...over,
});
const RULES = [
  rule('SAMPLE-01', 2, { status: 'tested' }),
  rule('SAMPLE-01', 1),
  rule('SAMPLE-02', 1, {
    domain: 'lighting',
    kind: 'instruction',
    title: 'Sample wording about lamps',
    value: { text: 'Invented guidance: describe where the sample lamp stands and what it lights.' },
    status: 'draft',
    source_kind: 'ai',
    tests: [],
  }),
  rule('SAMPLE-03', 1, {
    domain: 'engineering',
    title: 'Sample shelf load',
    status: 'tested',
    approver_note: 'Sample note: an engineer has not looked at this.',
  }),
];
const knowledge = (n: number, over: Json = {}) => ({
  id: uid(500 + n),
  kind: 'material',
  key: `sample-material-${n}`,
  region: null,
  version: 1,
  title: `Sample material ${n}`,
  body: 'Invented note for the test stub. It says how a made-up material looks and how to clean it.',
  value: {},
  basis: 'assumption',
  source_id: 'sample-source',
  tags: ['sample'],
  room_types: ['kitchen'],
  styles: [],
  materials: [],
  budget_band: 'mid',
  status: 'active',
  source_kind: 'seed',
  reviewed_by: null,
  reviewed_at: null,
  updated_at: T(12),
  ...over,
});
const KNOWLEDGE = [
  knowledge(1),
  knowledge(2, { status: 'draft', source_id: null, source_kind: 'ai', budget_band: null }),
  knowledge(3, { kind: 'lighting', key: 'sample-lamp', title: 'Sample lamp', region: 'IN' }),
];

// Feature status --------------------------------------------------------------------------------
const flag = (id: string, title: string, over: Json = {}) => ({
  id,
  title,
  area: 'Room design',
  brief: false,
  built: true,
  note: 'Sample note for the test stub: where the feature lives and what is missing.',
  backing: [],
  follows: null,
  requires: [],
  defaults: { local: true, staging: true, production: false },
  override: null,
  here: { state: 'on', source: 'environment', missing: [] },
  last_change: null,
  ...over,
});
const features = {
  environment: 'local',
  flags: [
    flag('room_upload', 'Sample feature one'),
    flag('photo_analysis', 'Sample feature two', {
      here: { state: 'not_set_up', source: 'switch', missing: ['ai_key'] },
    }),
    flag('ai_redesign', 'Sample feature three', {
      override: false,
      here: { state: 'off', source: 'override', missing: [] },
      last_change: {
        at: T(14),
        action: 'settings.update',
        key: 'features.flags',
        actor: 'Sample Staff',
        reason: 'Sample reason',
      },
    }),
  ],
  needs: { ai_key: false, rate_source: false, vastu_source: true, row_rules: true },
  providers: [
    {
      name: 'gemini',
      key_configured: false,
      adapter_built: true,
      allowed_here: true,
      enabled_in_settings: false,
      used_by: ['room_analysis', 'room_redesign'],
    },
    {
      name: 'fake',
      key_configured: null,
      adapter_built: true,
      allowed_here: true,
      enabled_in_settings: true,
      used_by: [],
    },
  ],
};

// Suppliers -------------------------------------------------------------------------------------
const supplier = (n: number, name: string, over: Json = {}) => ({
  id: uid(200 + n),
  slug: `sample-supplier-${n}`,
  name,
  legal_name: null,
  city: 'gurugram',
  contact_name: null,
  contact_phone: null,
  contact_email: null,
  status: 'onboarding',
  verified_at: null,
  notes: null,
  source_count: 0,
  product_count: 0,
  created_at: T(3),
  member_count: 0,
  profile_waiting: false,
  public_url: null,
  ...over,
});
const suppliers = {
  data: [
    supplier(1, 'Sample Tile Supplier', {
      legal_name: 'Sample Tile Supplier (invented)',
      contact_name: 'Sample Contact',
      contact_email: 'contact@supplier.example',
      status: 'active',
      verified_at: T(5),
      source_count: 1,
      product_count: 12,
      member_count: 2,
      profile_waiting: true,
      notes: 'Sample note for the test stub.',
      public_url: 'https://supplier.example/',
    }),
    supplier(2, 'Sample Lamp Supplier'),
    supplier(3, 'Sample Paint Supplier', { status: 'paused', product_count: 3, source_count: 1 }),
  ],
};
const member = (n: number, role: string, status: string) => ({
  id: uid(220 + n),
  supplier_id: SAMPLE_SUPPLIER,
  phone: null,
  name: `Sample Member ${n}`,
  role,
  status,
  linked_at: status === 'invited' ? null : T(6),
  removed_at: null,
  removed_reason: null,
  created_at: T(5),
});
const supplierMembers = { data: [member(1, 'owner', 'active'), member(2, 'member', 'invited')] };
const supplierProfile = {
  organisation: {
    id: SAMPLE_SUPPLIER,
    slug: 'sample-supplier-1',
    name: 'Sample Tile Supplier',
    city: 'gurugram',
    status: 'active',
    verified_on: '2026-11-05',
  },
  published: {
    about: 'Sample words: an invented shop that sells invented tiles.',
    service_areas: ['gurugram'],
    delivery_notes: null,
  },
  published_at: T(6),
  waiting: {
    about: 'Sample words, changed: an invented shop that sells invented tiles and grout.',
    service_areas: ['gurugram'],
    delivery_notes: 'Sample delivery note.',
  },
  waiting_since: T(18),
  staff_note: null,
  public_url: 'https://supplier.example/',
  waiting_by: 'Sample Member 1',
};

// Job record ------------------------------------------------------------------------------------
const line = (n: number, room: string, label: string, quantity: number, rate: number) => ({
  line_no: n,
  line_key: uid(20 + n),
  room,
  kind: 'item',
  label,
  quantity,
  unit: 'nos',
  rate_paise: rate,
  spec: null,
  source: null,
  amount_paise: quantity * rate,
});
const LINES = [
  line(1, 'Sample kitchen', 'Sample cabinet', 2, 100_000),
  line(2, 'Sample living room', 'Sample shelf', 1, 50_000),
];
const PRO = { user_id: uid(12), side: 'professional', display_name: 'Sample Professional' };
const HOME = { user_id: uid(11), side: 'homeowner', display_name: 'Sample Homeowner' };
const event = (n: number, kind: string, actor: Json, over: Json = {}) => ({
  id: uid(60 + n),
  kind,
  actor,
  version: null,
  fields: [],
  cancel_code: null,
  created_at: T(4 + n),
  ...over,
});
const milestone = (n: number, title: string, over: Json = {}) => ({
  id: uid(30 + n),
  milestone_key: uid(35 + n),
  seq: n,
  title,
  agreed_condition: 'Sample condition',
  agreed_amount_paise: null,
  planned_date: '2026-12-10',
  due_date: '2026-12-10',
  status: 'planned',
  note: null,
  estimate_version: 1,
  started_at: null,
  submitted_at: null,
  confirmed_at: null,
  slip: { moves: 0, days: 0 },
  evidence_count: 0,
  date_changes: [],
  ...over,
});
const job = {
  id: SAMPLE_JOB,
  conversation_id: uid(2),
  title: 'Sample kitchen and living room',
  status: 'active',
  homeowner: { user_id: HOME.user_id, display_name: HOME.display_name, is_former_member: false },
  professional: {
    user_id: PRO.user_id,
    display_name: PRO.display_name,
    is_former_member: false,
    professional_id: uid(13),
    name_snapshot: 'Sample Studio',
  },
  design: null,
  board_id: null,
  accepted_estimate_version: 1,
  accepted_at: T(7),
  closed_at: null,
  cancelled_at: null,
  cancel_code: null,
  cancel_reason: null,
  frozen: false,
  has_draft: true,
  estimates: [
    {
      version: 1,
      status: 'accepted',
      payment_terms: 'Sample terms.',
      change_reason: null,
      gst_mode: null,
      gst_rate_percent: null,
      subtotal_paise: 250_000,
      gst_paise: null,
      total_paise: 250_000,
      lines: LINES,
      milestones: [],
      sent_at: T(6),
      decided_at: T(7),
      created_at: T(5),
      updated_at: T(7),
    },
  ],
  milestones: [
    milestone(1, 'Sample cabinets fitted', {
      status: 'submitted',
      started_at: T(8),
      submitted_at: T(18),
      due_date: '2026-12-14',
      slip: { moves: 1, days: 4 },
      evidence_count: 2,
      date_changes: [
        {
          from_date: '2026-12-10',
          to_date: '2026-12-14',
          reason: 'Sample reason: a late delivery',
          created_at: T(15),
        },
      ],
    }),
    milestone(2, 'Sample shelf fitted'),
  ],
  issues: [
    {
      id: uid(41),
      kind: 'snag',
      title: 'Sample hinge is loose',
      detail: 'Sample detail.',
      severity: 'major',
      status: 'reopened',
      owner: 'professional',
      raised_by: 'homeowner',
      fixed_by: 'professional',
      due_date: '2026-11-17',
      overdue: true,
      days_overdue: 3,
      milestone_id: null,
      room: null,
      location_note: 'Sample corner',
      resolution_note: 'Sample fix',
      reopen_count: 1,
      report_photo_count: 2,
      fix_photo_count: 1,
      started_at: T(12),
      fixed_at: T(13),
      accepted_at: null,
      created_at: T(11),
      updated_at: T(14),
      history: [
        {
          kind: 'issue_raised',
          from: null,
          to: 'open',
          by: 'homeowner',
          reason: null,
          created_at: T(11),
        },
        {
          kind: 'issue_reopened',
          from: 'fixed',
          to: 'reopened',
          by: 'homeowner',
          reason: 'Sample reason',
          created_at: T(14),
        },
      ],
    },
  ],
  handover: {
    requested_at: T(19),
    lines: [
      {
        line_key: uid(21),
        line_no: 1,
        room: 'Sample kitchen',
        label: 'Sample cabinet',
        quantity: 2,
        unit: 'nos',
        amount_paise: 200_000,
        estimate_version: 1,
        result: 'as_agreed',
        note: null,
        checked_at: T(20),
        changed_in_version: null,
      },
      {
        line_key: uid(22),
        line_no: 2,
        room: 'Sample living room',
        label: 'Sample shelf',
        quantity: 1,
        unit: 'nos',
        amount_paise: 50_000,
        estimate_version: 1,
        result: null,
        note: null,
        checked_at: null,
        changed_in_version: null,
      },
    ],
    outstanding_count: 2,
    latest_export_status: null,
  },
  closure: {
    ready: false,
    missing_count: 2,
    not_done_count: 0,
    approved_at: null,
    items: [
      {
        kind: 'handover_requested',
        id: null,
        label: 'Handover asked for',
        done: true,
        status: null,
      },
      { kind: 'line_checked', id: uid(22), label: 'Sample shelf', done: false, status: null },
      {
        kind: 'issue_accepted',
        id: uid(41),
        label: 'Sample hinge is loose',
        done: false,
        status: 'reopened',
      },
    ],
  },
  events: [
    event(1, 'project_updated', PRO, { fields: ['created'] }),
    event(2, 'estimate_sent', PRO, { version: 1 }),
    event(3, 'estimate_accepted', HOME, { version: 1 }),
  ],
  created_at: T(5),
  updated_at: T(20),
};

// PT-10 part 3: appeals and the one queue (moderation-appeals.spec.ts).
export const SAMPLE_APPEAL = uid(401);
const sampleStaff = { id: uid(402), name: 'Sample Reviewer' };
const appeal = (n: number, over: Json = {}) => ({
  id: uid(400 + n),
  kind: 'report',
  case_id: uid(410 + n),
  target_type: 'portfolio_project',
  target_id: uid(420 + n),
  decision_reason: 'fake',
  decided_at: T(10 + n),
  original_staff: sampleStaff,
  member_user_id: SAMPLE_MEMBER,
  created_at: T(11 + n),
  outcome: null,
  appeal_decided_at: null,
  appeal_decided_by: null,
  can_decide: true,
  earlier_rights_notices: null,
  ...over,
});
const appeals = {
  data: [
    appeal(1),
    appeal(4, {
      kind: 'removal',
      target_type: 'file',
      decision_reason: 'rights_holder',
      earlier_rights_notices: 2,
      can_decide: false,
    }),
    appeal(5, {
      target_type: 'photo_answer',
      decision_reason: 'abuse',
      outcome: 'overturned',
      appeal_decided_at: T(18),
      appeal_decided_by: { id: uid(403), name: 'Sample Second Reviewer' },
    }),
  ],
  open_count: 2,
};
export const SAMPLE_APPEAL_CASE = {
  ...appeal(1),
  reason: 'Sample words: this is my own project and I can show the drawings for it.',
  counter_notice: null,
};
const moderationCase = (n: number, over: Json) => ({
  id: uid(440 + n),
  target_id: uid(450 + n),
  received_at: T(10 + n),
  due_at: T(11 + n),
  overdue: false,
  subject_user_id: SAMPLE_MEMBER,
  ...over,
});
const moderationQueue = [
  moderationCase(1, {
    kind: 'removal',
    overdue: true,
    target_type: 'file',
    reason: 'rights_holder',
    status: 'acknowledged',
    acknowledge_due_at: null,
    counter_notice_at: T(12),
    earlier_rights_notices: 1,
  }),
  moderationCase(2, {
    kind: 'report',
    target_type: 'photo_question',
    reason: 'privacy',
    status: 'open',
    severity: 'high',
    open_reports_on_target: 3,
  }),
  moderationCase(3, {
    kind: 'report',
    target_type: 'message',
    reason: 'abuse',
    status: 'in_review',
    severity: 'high',
    open_reports_on_target: 1,
  }),
];

/** Made-up budgets, one open and past its first alert, one used up. */
export const budgets = {
  computed_at: '2026-12-27T09:00:00.000Z',
  testers: 2,
  accounts: [
    {
      account: 'anthropic-testers',
      credit_paise: 1_900_000,
      used_paise: 1_020_300,
      held_paise: 1_200,
      left_paise: 878_500,
      used_pct: 53.8,
      from: '2026-12-27T00:00:00.000Z',
      until: '2027-01-26T00:00:00.000Z',
      who: 'testers',
      state: 'open',
      calls: 1310,
      pictures: 0,
    },
    {
      account: 'gemini',
      credit_paise: 14_690,
      used_paise: 14_690,
      held_paise: 0,
      left_paise: 0,
      used_pct: 100,
      from: '2026-12-27T00:00:00.000Z',
      until: '2027-01-26T00:00:00.000Z',
      who: 'testers',
      state: 'spent',
      calls: 25,
      pictures: 25,
    },
  ],
  by_model: [
    {
      account: 'anthropic-testers',
      capability: 'room_talk',
      model_id: 'claude-opus-5-6',
      calls: 1310,
      pictures: 0,
      cost_paise: 1_021_500,
    },
    {
      account: 'gemini',
      capability: 'room_redesign',
      model_id: 'gemini-3-pro-image',
      calls: 25,
      pictures: 25,
      cost_paise: 14_690,
    },
  ],
  by_person: [
    {
      user_id: '6f1b5a56-3c0f-4b7d-9a55-0d6a3f1c2e10',
      name: 'Sample Tester',
      calls: 1335,
      pictures: 25,
      cost_paise: 1_036_190,
    },
  ],
  by_project: [
    {
      project: '6f1b5a56-3c0f-4b7d-9a55-0d6a3f1c2e11',
      name: 'Sample home',
      calls: 1335,
      pictures: 25,
      cost_paise: 1_036_190,
    },
  ],
};

export const SAMPLES = {
  budgets,
  prices,
  memberCredits,
  queues,
  jobFailures,
  geometry,
  spend,
  rules: { data: RULES },
  knowledge: { data: KNOWLEDGE },
  features,
  suppliers,
  supplierMembers,
  supplierProfile,
  job,
  appeals,
  appealCase: SAMPLE_APPEAL_CASE,
  moderationCases: { data: moderationQueue, next_cursor: null, overdue_count: 1 },
};

const matches = (row: Json, url: URL, keys: string[]) =>
  keys.every((k) => !url.searchParams.get(k) || row[k] === url.searchParams.get(k));

/** The answer to one staff read, or null when it is not one of these pages. */
export function consoleSample(url: URL): unknown {
  const p = url.pathname.replace('/api/v1/admin', '');
  const fixed: Record<string, unknown> = {
    '/credits/prices': prices,
    [`/credits/${SAMPLE_MEMBER}`]: memberCredits,
    '/ops/queues': queues,
    '/ops/job-failures': jobFailures,
    '/ops/geometry': geometry,
    '/ai/spend': spend,
    '/ai/credits': budgets,
    '/appeals': appeals,
    '/features': features,
    '/studio/catalogue/suppliers': suppliers,
    [`/studio/catalogue/suppliers/${SAMPLE_SUPPLIER}/members`]: supplierMembers,
    [`/studio/catalogue/suppliers/${SAMPLE_SUPPLIER}/profile`]: supplierProfile,
    [`/projects/${SAMPLE_JOB}`]: job,
  };
  if (p in fixed) return fixed[p];
  if (p === '/moderation-queue')
    return {
      data: moderationQueue.filter((c) => matches(c, url, ['kind', 'target_type', 'reason'])),
      next_cursor: null,
      overdue_count: 1,
    };
  if (p === '/ai/rules') {
    const latest = RULES.filter((r) => r.id !== 'SAMPLE-01' || r.version === 2);
    return { data: latest.filter((r) => matches(r, url, ['domain', 'status', 'kind'])) };
  }
  if (p.startsWith('/ai/rules/')) return { data: RULES.filter((r) => p === `/ai/rules/${r.id}`) };
  if (p === '/ai/knowledge')
    return { data: KNOWLEDGE.filter((r) => matches(r, url, ['kind', 'status'])) };
  const item = /^\/ai\/knowledge\/([a-z_]+)\/([^/]+)$/.exec(p);
  if (item) return { data: KNOWLEDGE.filter((r) => r.kind === item[1] && r.key === item[2]) };
  return null;
}
