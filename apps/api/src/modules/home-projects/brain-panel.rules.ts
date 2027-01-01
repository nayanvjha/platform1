import {
  CONSULTATION_TIMELINE_LABELS,
  DIRECTORY_BUDGET_LABEL,
  formatInr,
  HONESTY_LABELS,
  overBudgetBand,
  PANEL_SECTION_KEYS,
  READING_ROOM_LABELS,
  type BrainEvidence,
  type BrainPanel,
  type BudgetDecision,
  type PanelConflict,
  type PanelFact,
  type PanelSectionKey,
  type PlanBrief,
  type ProjectRef,
  type ProjectRequestBrief,
  type ProjectRole,
} from '@tatva/contracts';
import {
  buildBrain,
  chosenFacts,
  constraintsOf,
  dayOf,
  type BrainInput,
} from './project-brain.service';

/** A quote on a job where the reader holds a seat. */
export interface PanelQuote {
  job_id: string;
  professional_name: string;
  version: number;
  status: 'sent' | 'accepted' | 'declined';
  quote_number: string | null;
  total_paise: number;
  milestones: number;
  confirmed: number;
}

/** A design or product the project holds. */
export interface PanelSelection {
  id: string;
  kind: 'concept' | 'product';
  title: string;
  made_with_ai: boolean;
  /** When the member picked this product from Shop the look. */
  chosen_at?: string;
}

export interface PanelInput {
  brain: BrainInput;
  role: ProjectRole;
  requestBrief: ProjectRequestBrief | null;
  statedCity: string | null;
  selections: PanelSelection[];
  /** The reader's own notes on their own saved ideas. */
  notes: { id: string; board_id: string; text: string }[];
  quotes: PanelQuote[];
  budgetDecisions: BudgetDecision[];
  /** Lines the reader approved for Tatva to remember. Null: not read. */
  remembered: number | null;
  /** What the owner shared with this professional. Null: nothing shared, or not a professional. */
  sharedBrief: PlanBrief | null;
}

const cap = (s: string, n = 300) => (s.length > n ? `${s.slice(0, n - 3)}...` : s);
const rupees = (paise: number) => formatInr(paise, { decimals: paise % 100 !== 0 });

const fact = (
  key: string,
  text: string,
  detail: string | null,
  evidence: BrainEvidence,
  label: string,
  ref: ProjectRef | null,
): PanelFact => ({
  key: key.slice(0, 160),
  text: cap(text),
  detail: detail === null ? null : cap(detail),
  evidence,
  source: { label, ref },
});

export const conflictKey = (q: Pick<PanelQuote, 'job_id' | 'version'>) =>
  `budget:${q.job_id}:${q.version}`;

const quoteWords = (q: PanelQuote) => q.quote_number ?? `version ${q.version}`;

/**
 * INT-07 FR-5: a quote more than 20% above the top of the budget band the owner gave. A declined
 * quote is settled, and an answered conflict stays answered. Tatva AI never settles one.
 */
export function budgetConflicts(
  quotes: readonly PanelQuote[],
  band: ProjectRequestBrief['budget_band'] | null,
  decisions: readonly BudgetDecision[],
): PanelConflict[] {
  if (!band) return [];
  const answered = new Set(decisions.map((d) => d.key));
  return quotes
    .filter(
      (q) =>
        q.status !== 'declined' &&
        overBudgetBand(q.total_paise, band) &&
        !answered.has(conflictKey(q)),
    )
    .slice(0, 10)
    .map((q) => ({
      key: conflictKey(q),
      title: 'A quote is above your budget',
      a: fact(
        'budget_band',
        `Your budget: ${DIRECTORY_BUDGET_LABEL[band]}`,
        null,
        'project_provided',
        'From your brief',
        { kind: 'brief', id: null },
      ),
      b: fact(
        `quote:${q.job_id}`,
        `The quote: ${rupees(q.total_paise)}`,
        q.professional_name,
        'project_provided',
        'From the quote',
        { kind: 'quote', id: q.job_id },
      ),
      job_id: q.job_id,
    }));
}

/** The words kept for an answered conflict. */
export function decisionText(c: PanelConflict, keep: 'a' | 'b'): string {
  return keep === 'a'
    ? cap(`Budget kept. ${c.a.text}`)
    : cap(`Budget changed to fit the quote. ${c.b.text}`);
}

function quoteFacts(quotes: readonly PanelQuote[], mine: 'member' | 'professional') {
  const decisions: PanelFact[] = [];
  const selections: PanelFact[] = [];
  const facts: PanelFact[] = [];
  for (const q of quotes) {
    const ref: ProjectRef = { kind: 'quote', id: q.job_id };
    const who = mine === 'member' ? q.professional_name : null;
    if (q.status === 'accepted')
      decisions.push(
        fact(
          `quote_accepted:${q.job_id}`,
          `Quote accepted: ${quoteWords(q)}`,
          who,
          'project_provided',
          'From the quote',
          ref,
        ),
      );
    const state = { sent: 'waiting for an answer', accepted: 'accepted', declined: 'declined' };
    selections.push(
      fact(
        `quote:${q.job_id}`,
        `Quote ${quoteWords(q)}: ${state[q.status]}`,
        [who, rupees(q.total_paise)].filter(Boolean).join('. '),
        'project_provided',
        'From the quote',
        ref,
      ),
    );
    if (q.milestones > 0)
      facts.push(
        fact(
          `milestones:${q.job_id}`,
          `${q.confirmed} of ${q.milestones} ${
            q.milestones === 1 ? 'milestone' : 'milestones'
          } confirmed`,
          who,
          'calculated',
          'From the job',
          { kind: 'job', id: q.job_id },
        ),
      );
  }
  return { decisions, selections, facts };
}

/**
 * INT-07 FR-4, FR-7: the panel for one reader. Pure, so who sees what is tested without a database.
 * Every line names its source and its evidence. A reader who cannot open a record gets its name and
 * no link.
 */
export function buildPanel(input: PanelInput): BrainPanel {
  const sections = new Map<PanelSectionKey, PanelFact[]>(PANEL_SECTION_KEYS.map((k) => [k, []]));
  const put = (k: PanelSectionKey, ...f: PanelFact[]) => sections.get(k)!.push(...f);
  const head = {
    project_id: input.brain.project.id,
    project_name: input.brain.project.name,
    generated_at: input.brain.generatedAt,
  };
  const list = () =>
    PANEL_SECTION_KEYS.map((key) => ({ key, items: sections.get(key)!.slice(0, 300) }));

  if (input.role === 'professional') {
    for (const c of constraintsOf({ requirements: null, brief: input.sharedBrief, jobs: null }))
      put('facts', fact(c.key, c.text, c.detail, c.evidence, 'Shared with you', null));
    const q = quoteFacts(input.quotes, 'professional');
    put('facts', ...q.facts);
    put('decisions', ...q.decisions);
    put('selections', ...q.selections);
    return {
      ...head,
      audience: 'professional',
      conflicts: [],
      can_resolve: false,
      sections: list().filter((s) => s.items.length > 0),
      remembered: null,
    };
  }

  const brain = buildBrain(input.brain);
  const owner = input.role === 'owner';
  const brief: ProjectRef = { kind: 'brief', id: null };
  const plan: ProjectRef | null = brain.plan_id ? { kind: 'plan', id: brain.plan_id } : null;

  for (const c of constraintsOf({ ...input.brain, jobs: null }))
    put('facts', fact(c.key, c.text, c.detail, c.evidence, 'From your brief', brief));
  const r = input.requestBrief;
  if (r?.budget_band)
    put(
      'facts',
      fact(
        'budget_band',
        `Budget band: ${DIRECTORY_BUDGET_LABEL[r.budget_band]}`,
        null,
        'project_provided',
        'From your brief',
        brief,
      ),
    );
  if (r?.room_focus)
    put(
      'facts',
      fact(
        'room_focus',
        `Room: ${READING_ROOM_LABELS[r.room_focus]}`,
        r.area_sqft ? `${r.area_sqft} sq ft` : null,
        'project_provided',
        'From your brief',
        brief,
      ),
    );
  if (r?.timeline)
    put(
      'facts',
      fact(
        'timeline',
        `Timeline: ${CONSULTATION_TIMELINE_LABELS[r.timeline]}`,
        null,
        'project_provided',
        'From your brief',
        brief,
      ),
    );
  if (input.statedCity && !input.brain.requirements?.city)
    put(
      'facts',
      fact('city', `City: ${input.statedCity}`, null, 'project_provided', 'From your brief', brief),
    );
  for (const n of input.notes.slice(0, 40))
    put(
      'facts',
      fact(
        `note:${n.id}`,
        `Liked because: ${n.text}`,
        null,
        'project_provided',
        'From your saves',
        {
          kind: 'board',
          id: n.board_id,
        },
      ),
    );

  const statusWord = { met: 'Met', open: 'Open', conflict: 'Conflict' } as Record<string, string>;
  for (const a of brain.asked)
    put(
      'requirements',
      fact(
        a.key,
        a.text,
        [statusWord[a.status] ?? a.status, a.detail].filter(Boolean).join('. '),
        a.evidence,
        'From your brief',
        { kind: 'requirements', id: null },
      ),
    );

  const quotes = quoteFacts(input.quotes, 'member');
  put('facts', ...quotes.facts);
  put('decisions', ...quotes.decisions);
  for (const d of brain.decisions)
    put(
      'decisions',
      fact(
        `decision:${d.key}`,
        d.label,
        d.by_name ? `Confirmed by ${d.by_name}` : null,
        d.evidence,
        d.source === 'remembered' ? 'Tatva remembers' : 'From your brief',
        d.source === 'remembered'
          ? { kind: 'memory', id: null }
          : { kind: 'requirements', id: null },
      ),
    );
  // Approved only, and only the last word on each thing. A quote's approval is the line above.
  const replaced = new Set((brain.approvals ?? []).map((a) => a.supersedes_id));
  for (const a of brain.approvals ?? []) {
    if (a.decision !== 'approved' || replaced.has(a.id) || a.scope === 'commercial') continue;
    put(
      'decisions',
      fact(
        `approval:${a.id}`,
        `${APPROVED[a.subject_kind] ?? 'Record'} approved, version ${a.subject_version}`,
        `By ${a.approver_name}`,
        'project_provided',
        'From approvals',
        { kind: 'approvals', id: null },
      ),
    );
  }
  if (owner)
    for (const d of input.budgetDecisions)
      put('decisions', fact(d.key, d.text, null, 'project_provided', 'Decided by you', brief));

  // INT-02 FR-6: what was chosen for each room comes first, in the Brain's own words. The same
  // picture is not listed again below as one of the concepts.
  const chosenAssets = new Set((input.brain.chosen ?? []).map((c) => c.asset_id));
  // Said only where choices are kept at all, so an off switch never reads as "nobody chose this".
  const notChosen = input.brain.chosen ? '. Not chosen' : '';
  for (const c of chosenFacts(input.brain.chosen))
    put(
      'selections',
      fact(c.key, c.text, c.detail, c.evidence, 'From your concepts', {
        kind: 'concepts',
        id: null,
      }),
    );
  for (const s of input.selections.filter((x) => !chosenAssets.has(x.id)))
    put(
      'selections',
      fact(
        `${s.kind}:${s.id}`,
        s.title,
        s.kind === 'product' && s.chosen_at
          ? `Product chosen by you, ${dayOf(s.chosen_at)}`
          : `${
              s.kind === 'product'
                ? 'Product'
                : s.made_with_ai
                  ? HONESTY_LABELS.ai_concept.text
                  : 'Concept'
            }${notChosen}`,
        s.made_with_ai ? 'generated' : 'project_provided',
        s.kind === 'product' ? 'From your project' : 'From your concepts',
        { kind: s.kind === 'product' ? 'ideas' : 'concepts', id: null },
      ),
    );
  put('selections', ...quotes.selections);

  const sure = {
    estimated: 'Size estimated',
    calibrated: 'Size set from a typed length',
    site_verified: 'Measured on site',
  } as const;
  for (const room of brain.rooms)
    put(
      'rooms',
      fact(
        `room:${room.key}`,
        room.text,
        [room.detail, room.size ? sure[room.size] : null].filter(Boolean).join('. ') || null,
        room.evidence,
        'From your plan',
        plan,
      ),
    );
  for (const a of brain.attention)
    put(
      'open',
      fact(
        `open:${a.key}`,
        a.text,
        a.detail,
        a.evidence,
        a.resolve === 'plan' ? 'From your plan' : 'From your brief',
        a.resolve === 'plan' ? plan : { kind: 'requirements', id: null },
      ),
    );

  return {
    ...head,
    audience: 'member',
    conflicts: owner
      ? budgetConflicts(input.quotes, r?.budget_band ?? null, input.budgetDecisions)
      : [],
    can_resolve: owner,
    sections: list(),
    remembered: input.remembered === null ? null : { count: input.remembered },
  };
}

const APPROVED: Partial<Record<string, string>> = {
  redesign: 'Design',
  design_version: 'Design',
  plan_version: 'Plan',
  plan_quote: 'Plan quote',
  execution: 'Work',
  drawing_issue: 'Drawing',
  sample: 'Sample',
};
