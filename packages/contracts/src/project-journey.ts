import type { ProBudgetBand } from './professionals';
import { BrainEvidence } from './project-brain';
import { HomeNextStep } from './next-step';
import { Money } from './quotation-studio';
import { z } from './zod';

/**
 * INT-07 (switch `mvx_brain_panel`): where a project has got to, and what it knows. Both are read
 * from the project's own records on every request; no model writes a word of them and nothing here
 * guesses. A stage or a line the reader may not see is left out, never drawn as empty.
 */
export const JOURNEY_STAGE_KEYS = [
  'ideas',
  'brief',
  'concept',
  'plan',
  'professional',
  'quote',
  'job',
] as const;
export const JourneyStageKey = z.enum(JOURNEY_STAGE_KEYS);
export type JourneyStageKey = z.infer<typeof JourneyStageKey>;

export const JOURNEY_STAGE_LABEL: Readonly<Record<JourneyStageKey, string>> = Object.freeze({
  ideas: 'Ideas',
  brief: 'Brief',
  concept: 'Concept',
  plan: 'Plan',
  professional: 'Professional',
  quote: 'Quote',
  job: 'Job',
});

export const JourneyStageState = z.enum(['done', 'current', 'todo', 'skipped']);
export type JourneyStageState = z.infer<typeof JourneyStageState>;
/** The state in words, so it is never colour alone. */
export const JOURNEY_STATE_WORD: Readonly<Record<JourneyStageState, string>> = Object.freeze({
  done: 'Done',
  current: 'Now',
  todo: 'Next',
  skipped: 'Not needed',
});

/** A record on the project, by kind and id; each app opens its own screen for it. */
export const ProjectRef = z
  .object({
    kind: z.enum([
      'ideas',
      'boards',
      'board',
      'brief',
      'requirements',
      'concepts',
      'plan',
      'plans',
      'professionals',
      'job',
      'quote',
      'approvals',
      'memory',
    ]),
    id: z.uuid().nullable(),
  })
  .strict();
export type ProjectRef = z.infer<typeof ProjectRef>;

export const JourneyStage = z
  .object({
    key: JourneyStageKey,
    state: JourneyStageState,
    /** What was counted, in words ("5 saved ideas", "2 of 6 milestones confirmed"). */
    counts: z.array(z.string().min(1).max(80)).max(4),
    /** Null for a reader who sees counts only. */
    link: ProjectRef.nullable(),
  })
  .strict();
export type JourneyStage = z.infer<typeof JourneyStage>;

/** `GET /home-projects/{id}/journey`. */
export const ProjectJourney = z
  .object({
    project_id: z.uuid(),
    stages: z.array(JourneyStage).max(JOURNEY_STAGE_KEYS.length),
    /** The step the Home card shows, from the same rules; null when hidden or not theirs to take. */
    next_step: HomeNextStep.nullable(),
    /** The owner or an editor may mark a stage "Not needed". */
    can_skip: z.boolean(),
  })
  .strict();
export type ProjectJourney = z.infer<typeof ProjectJourney>;

export const PanelFact = z
  .object({
    key: z.string().min(1).max(160),
    text: z.string().min(1).max(300),
    detail: z.string().max(300).nullable(),
    evidence: BrainEvidence,
    /** Where the line comes from, and the record to open; null when the reader cannot open it. */
    source: z.object({ label: z.string().min(1).max(60), ref: ProjectRef.nullable() }).strict(),
  })
  .strict();
export type PanelFact = z.infer<typeof PanelFact>;

export const PANEL_SECTION_KEYS = [
  'facts',
  'requirements',
  'decisions',
  'selections',
  'rooms',
  'open',
] as const;
export const PanelSectionKey = z.enum(PANEL_SECTION_KEYS);
export type PanelSectionKey = z.infer<typeof PanelSectionKey>;
export const PANEL_SECTION_LABEL: Readonly<Record<PanelSectionKey, string>> = Object.freeze({
  facts: 'Facts',
  requirements: 'Requirements',
  decisions: 'Decisions',
  selections: 'Selections',
  rooms: 'Rooms',
  open: 'Open questions',
});

/** The five evidence labels in words (North Star P8). */
export const EVIDENCE_LABEL: Readonly<Record<BrainEvidence, string>> = Object.freeze({
  verified_source: 'Verified source',
  project_provided: 'Project provided',
  calculated: 'Calculated',
  inferred: 'Inferred',
  generated: 'Generated',
});

/** Two facts that disagree. Only the owner settles it. */
export const PanelConflict = z
  .object({
    key: z.string().min(1).max(160),
    title: z.string().max(120),
    a: PanelFact,
    b: PanelFact,
    /** The job whose professional can be asked. */
    job_id: z.uuid(),
  })
  .strict();
export type PanelConflict = z.infer<typeof PanelConflict>;

/** `GET /home-projects/{id}/brain-panel`. */
export const BrainPanel = z
  .object({
    project_id: z.uuid(),
    project_name: z.string().min(1).max(120),
    generated_at: z.iso.datetime({ offset: false }),
    /** `professional`: only what was shared with them, their own quote and their own job. */
    audience: z.enum(['member', 'professional']),
    conflicts: z.array(PanelConflict).max(10),
    can_resolve: z.boolean(),
    sections: z
      .array(z.object({ key: PanelSectionKey, items: z.array(PanelFact).max(300) }).strict())
      .max(PANEL_SECTION_KEYS.length),
    /** "Tatva remembers": lines the reader approved themselves. Null when that is not theirs. */
    remembered: z
      .object({ count: z.number().int().min(0) })
      .strict()
      .nullable(),
  })
  .strict();
export type BrainPanel = z.infer<typeof BrainPanel>;

export const ResolvePanelConflict = z
  .object({ key: z.string().min(1).max(160), keep: z.enum(['a', 'b']) })
  .strict();
export type ResolvePanelConflict = z.infer<typeof ResolvePanelConflict>;

/** One stored answer to a budget conflict (`home_projects.budget_decisions`). */
export const BudgetDecision = z
  .object({
    key: z.string().min(1).max(160),
    keep: z.enum(['a', 'b']),
    text: z.string().min(1).max(300),
    at: z.iso.datetime({ offset: false }),
  })
  .strict();
export type BudgetDecision = z.infer<typeof BudgetDecision>;

/** The top of each band in paise; the open band has none, so nothing is ever over it. */
export const BUDGET_BAND_TOP_PAISE: Readonly<Record<ProBudgetBand, number | null>> = Object.freeze({
  under_5l: 5_00_000_00,
  '5_to_15l': 15_00_000_00,
  '15_to_40l': 40_00_000_00,
  '40l_plus': null,
});

/** The band a total falls in. */
export function bandOfPaise(paise: number): ProBudgetBand {
  for (const band of ['under_5l', '5_to_15l', '15_to_40l'] as const)
    if (paise <= BUDGET_BAND_TOP_PAISE[band]!) return band;
  return '40l_plus';
}

/** FR-5: more than 20% above the top of the band. Whole paise, so exactly 20% is not a conflict. */
export function overBudgetBand(totalPaise: number, band: ProBudgetBand | null): boolean {
  const top = band === null ? null : BUDGET_BAND_TOP_PAISE[band];
  return top !== null && totalPaise * 5 > top * 6;
}

// -- INT-06: the start of a job (switch `mvx_job_start`) ---------------------------------------

export const START_CHECKLIST_KEYS = [
  'confirm_start_date',
  'site_visit_note',
  'invite_family',
  'set_reminders',
] as const;
export const StartChecklistKey = z.enum(START_CHECKLIST_KEYS);
export type StartChecklistKey = z.infer<typeof StartChecklistKey>;

/** A project step that starts with these words is the site visit note the checklist asks for. */
export const SITE_VISIT_STEP_PREFIX = 'Site visit: ';
/** A dismissed checklist comes back after this many days while something is still open. */
export const START_CHECKLIST_RETURNS_DAYS = 7;

/** `GET /projects/{id}/start-checklist`: the homeowner's own first actions, ticked by records. */
export const StartChecklist = z
  .object({
    job_id: z.uuid(),
    home_project_id: z.uuid().nullable(),
    quote_number: z.string().nullable(),
    version: z.number().int().min(1),
    /** The amount agreed: the quote's total, plus the chosen fee option's. */
    total: Money,
    /** The fee option chosen with the acceptance, and its own fee with GST. */
    option: z.object({ title: z.string(), total: Money }).strict().nullable(),
    /** What of the agreed amount is in no stage yet; left out when the stages carry it all. */
    unstaged: Money.optional(),
    people: z
      .array(z.object({ name: z.string(), role: z.enum(['you', 'professional']) }).strict())
      .max(2),
    items: z
      .array(z.object({ key: StartChecklistKey, label: z.string(), done: z.boolean() }).strict())
      .length(START_CHECKLIST_KEYS.length),
    /** False once put away, until it returns. */
    show: z.boolean(),
  })
  .strict();
export type StartChecklist = z.infer<typeof StartChecklist>;

/**
 * `POST /projects/{id}/start-checklist/project`: the homeowner puts a job that is on no project on
 * one of their own, so its note and family have somewhere to go.
 */
export const LinkJobProjectBody = z.object({ home_project_id: z.uuid() }).strict();
export type LinkJobProjectBody = z.infer<typeof LinkJobProjectBody>;

/**
 * `POST /projects/{id}/start-checklist/dates`: the milestones and dates the homeowner was looking at.
 * If one has moved since, the server refuses (`dates_changed`), so no unseen date is confirmed.
 */
export const ConfirmDatesBody = z
  .object({
    milestones: z
      .array(z.object({ id: z.uuid(), due_date: z.iso.date() }).strict())
      .min(1)
      .max(50),
  })
  .strict();
export type ConfirmDatesBody = z.infer<typeof ConfirmDatesBody>;

export const START_CHECKLIST_LABEL: Readonly<Record<StartChecklistKey, string>> = Object.freeze({
  confirm_start_date: 'Confirm the milestone dates',
  site_visit_note: 'Add the site address and visit note',
  invite_family: 'Invite family to the project',
  set_reminders: 'Turn on reminders',
});

/** FR-7: "2 of 6 milestones confirmed; 1 issue open". Counted, never written by a model. */
export function weeklyUpdateLine(confirmed: number, total: number, openIssues: number): string {
  const stages =
    total === 0
      ? 'No milestones agreed'
      : `${confirmed} of ${total} ${total === 1 ? 'milestone' : 'milestones'} confirmed`;
  const issues =
    openIssues === 0
      ? 'no issues open'
      : `${openIssues} ${openIssues === 1 ? 'issue' : 'issues'} open`;
  return `${stages}; ${issues}`;
}
