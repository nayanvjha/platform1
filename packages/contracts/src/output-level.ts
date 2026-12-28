import { z } from './zod';
import { type DesignOutputStatus } from './design-status';

/**
 * Scenario 2 W1.01 (AD-S2-10): the five output levels every artefact shows, so a Tatva AI picture
 * is never read as a measured or checked design.
 *
 * The level is always derived here, from the artefact's own record. It is never accepted from a
 * client or from Tatva AI text, and no input can lift a Tatva AI picture above level 1.
 * Level 5 needs a handover record (a later wave), so `outputLevel` never returns it yet.
 */
export const OutputLevel = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
]);
export type OutputLevel = z.infer<typeof OutputLevel>;

/** The words printed on screen, in PNG and PDF footers and on share pages. */
export const OUTPUT_LEVEL_LABELS: Readonly<Record<OutputLevel, string>> = {
  1: 'Level 1: Visual idea only',
  2: 'Level 2: Measured layout',
  3: 'Level 3: Editable model, checked',
  4: 'Level 4: Technical drawing, needs professional review',
  5: 'Level 5: Built and handed over',
};

/** One line on what the level proves and what it does not (the badge explanation). */
export const OUTPUT_LEVEL_HINTS: Readonly<Record<OutputLevel, string>> = {
  1: 'A picture to explore a look. Sizes and safety are not checked. Measure the room and make a plan before you buy or build.',
  2: 'A layout with sizes. Sizes may be estimates and nothing is checked yet.',
  3: 'Tatva checks passed on the model. Not a professional review.',
  4: 'A professional approval is recorded. Check the drawing with them before work starts.',
  5: 'Built on site and handed over.',
};

/** The reasons a read carries beside the level (plain words, shown in the explanation). */
export const OUTPUT_LEVEL_REASONS = {
  madeWithAi: 'Made with Tatva AI',
  visualConcept: 'Pictures only, no design',
  notChecked: 'Not checked',
  estimated: 'Sizes are estimates or not checked',
  checked: 'Tatva checks passed',
  noApproval: 'No professional approval recorded',
  approvalUnread: 'Professional approval not shown here',
  approved: 'Professional approval recorded',
  /** PS-05 (FR-7): a plan drawn over a picture whose scale was never set from a typed length. */
  notScaled: 'Sizes not measured: scale not set',
} as const;

/**
 * PS-05 (FR-7): the words in place of "Level 2: Measured layout" when the plan's sizes were never
 * measured (an image underlay not calibrated from a typed length). The level number is unchanged,
 * so stored and older readers keep working; only the words a person reads differ.
 */
export const OUTPUT_LEVEL_NOT_SCALED_LABEL = 'Level 2: Sizes not measured';
export const OUTPUT_LEVEL_NOT_SCALED_HINT =
  'A layout drawn over a picture whose scale was never set. Set the scale from one length you know before trusting any size.';

/** The label for a read: the level's own words, or the not-measured words (PS-05 FR-7). */
export function outputLevelLabel(r: OutputLevelResult): string {
  return r.output_level === 2 && r.output_level_reason === OUTPUT_LEVEL_REASONS.notScaled
    ? OUTPUT_LEVEL_NOT_SCALED_LABEL
    : OUTPUT_LEVEL_LABELS[r.output_level];
}

/** Level 2 for a plan Tatva's rules have read: its level's own words say nothing is checked. */
export const RULE_CHECKED_HINT =
  "A layout with sizes. Sizes may be estimates. Checked by Tatva's rules, not by a professional.";

/**
 * The one-line hint for a read (PS-05 FR-7), matching `outputLevelLabel`. `planStatus` when the
 * caller has it: a level says less than the plan's own status about what was checked.
 */
export function outputLevelHint(r: OutputLevelResult, planStatus?: string | null): string {
  if (planStatus === 'rule_checked' && r.output_level_reason === OUTPUT_LEVEL_REASONS.estimated)
    return RULE_CHECKED_HINT;
  return r.output_level === 2 && r.output_level_reason === OUTPUT_LEVEL_REASONS.notScaled
    ? OUTPUT_LEVEL_NOT_SCALED_HINT
    : OUTPUT_LEVEL_HINTS[r.output_level];
}

/** PS-05 (FR-8): what no Tatva check looks at, said beside every plan label. */
export const PLAN_NOT_CHECKED = 'Tatva checks do not cover structure, plumbing or electrical.';

/** `home_plan_versions.status` (0039_home_plans.sql). */
export const PlanVersionStatus = z.enum([
  'ai_generated',
  'user_edited',
  'rule_checked',
  'geometry_validated',
  'professionally_reviewed',
  'site_verified',
  'execution_approved',
]);
export type PlanVersionStatus = z.infer<typeof PlanVersionStatus>;

export interface OutputLevelInput {
  /** The artefact is a Tatva AI picture (`made_with_ai`). Always level 1. */
  madeWithAi?: boolean | null;
  /** AI3-02 status of a workspace output. */
  designStatus?: DesignOutputStatus | null;
  /** The plan version status. */
  planStatus?: string | null;
  /** An approvals row exists for this subject (W0.04). Needed for level 4. */
  hasApproval?: boolean | null;
  /**
   * PS-05 (FR-7): the plan's scale is known (PS-02 `scaleKnown`). `false` turns a level 2 read
   * into "Sizes not measured"; absent or null keeps the earlier behaviour for older readers.
   */
  scaleKnown?: boolean | null;
}

export interface OutputLevelResult {
  output_level: OutputLevel;
  output_level_reason: string;
}

const PLAN_LEVEL: Readonly<Record<PlanVersionStatus, 2 | 3 | 4>> = {
  ai_generated: 2,
  user_edited: 2,
  rule_checked: 2,
  geometry_validated: 3,
  professionally_reviewed: 4,
  site_verified: 4,
  execution_approved: 4,
};

const DESIGN_LEVEL: Readonly<Record<DesignOutputStatus, 1 | 2 | 3 | 4>> = {
  visual_concept: 1,
  preliminary_design: 2,
  dimensioned_design: 2,
  auto_checked: 3,
  professionally_reviewed: 4,
  approved_for_production: 4,
};

const result = (level: OutputLevel, reason: string): OutputLevelResult => ({
  output_level: level,
  output_level_reason: reason,
});

/**
 * The one level rule (W1.01):
 * - `made_with_ai`, or a `visual_concept` status: 1, whatever else is said;
 * - preliminary or dimensioned designs, and plan statuses ai_generated, user_edited, rule_checked: 2;
 * - auto_checked, or a geometry_validated plan: 3;
 * - professionally reviewed, approved, site verified or execution approved: 4 only when an
 *   approvals row exists, otherwise 3 with the reason "No professional approval recorded";
 * - missing or unknown input: 1 "Not checked", never higher.
 * When a design status and a plan status are both given, the lower level wins.
 */
export function outputLevel(input: OutputLevelInput): OutputLevelResult {
  if (input.madeWithAi === true) return result(1, OUTPUT_LEVEL_REASONS.madeWithAi);
  const levels: (1 | 2 | 3 | 4)[] = [];
  if (input.designStatus != null) {
    const l = DESIGN_LEVEL[input.designStatus];
    if (l === undefined) return result(1, OUTPUT_LEVEL_REASONS.notChecked);
    levels.push(l);
  }
  if (input.planStatus != null) {
    const parsed = PlanVersionStatus.safeParse(input.planStatus);
    if (!parsed.success) return result(1, OUTPUT_LEVEL_REASONS.notChecked);
    levels.push(PLAN_LEVEL[parsed.data]);
  }
  if (levels.length === 0) return result(1, OUTPUT_LEVEL_REASONS.notChecked);
  const level = Math.min(...levels) as 1 | 2 | 3 | 4;
  if (level === 1) return result(1, OUTPUT_LEVEL_REASONS.visualConcept);
  if (level === 2)
    return result(
      2,
      input.scaleKnown === false ? OUTPUT_LEVEL_REASONS.notScaled : OUTPUT_LEVEL_REASONS.estimated,
    );
  if (level === 3) return result(3, OUTPUT_LEVEL_REASONS.checked);
  return input.hasApproval === true
    ? result(4, OUTPUT_LEVEL_REASONS.approved)
    : result(3, OUTPUT_LEVEL_REASONS.noApproval);
}

/** The level of a Tatva AI picture: always 1. */
export const AI_PICTURE_LEVEL: OutputLevelResult = result(1, OUTPUT_LEVEL_REASONS.madeWithAi);

/** The two read fields, for `.extend()` on read schemas. Never part of a request body. */
export const OutputLevelFields = {
  output_level: OutputLevel,
  output_level_reason: z.string(),
};

/** "Made with Tatva AI. Level 1: Visual idea only": the footer words of exports. */
export const AI_PICTURE_FOOTER = `Made with Tatva AI. ${OUTPUT_LEVEL_LABELS[1]}`;

/** Above level 2 the level's own words say nothing about an unset scale, so this line does. */
export function unscaledNote(read: OutputLevelResult, scaleKnown: boolean): string | null {
  return !scaleKnown && read.output_level !== 2 ? OUTPUT_LEVEL_REASONS.notScaled : null;
}

/** PS-05: the hint where the caller did not read the approvals, so it says neither yes nor no. */
export const APPROVAL_UNREAD_HINT =
  'Tatva checks passed on the model. A professional approval, if one is recorded, is not shown here.';

export interface PlanLabel extends OutputLevelResult {
  label: string;
  hint: string;
  /** Said above level 2, where the level's own words do not mention an unset scale. */
  sizes: string | null;
  /** "Plan version 7." when the plan is a saved version. */
  version: string | null;
  notChecked: string;
}

/**
 * PS-05 (FR-7, FR-8): the words every plan surface prints for one version, from stored facts only.
 * `scaleKnown` is PS-02's reading of the scene, whatever the scale gate switch says.
 */
export function planLabel(input: {
  planStatus: string;
  scaleKnown: boolean;
  version?: number | null;
  /** Absent when this surface cannot read approvals; the label then claims neither way. */
  hasApproval?: boolean | null;
}): PlanLabel {
  let read = outputLevel(input);
  const unread =
    input.hasApproval == null && read.output_level_reason === OUTPUT_LEVEL_REASONS.noApproval;
  if (unread) read = result(3, OUTPUT_LEVEL_REASONS.approvalUnread);
  return {
    ...read,
    label: outputLevelLabel(read),
    hint: unread ? APPROVAL_UNREAD_HINT : outputLevelHint(read, input.planStatus),
    sizes: unscaledNote(read, input.scaleKnown),
    version: input.version ? `Plan version ${input.version}.` : null,
    notChecked: PLAN_NOT_CHECKED,
  };
}

/** The same words as lines, for drawings and files. */
export function planLabelLines(l: PlanLabel): string[] {
  return [`${l.label}.`, l.hint, l.sizes && `${l.sizes}.`, l.version, l.notChecked].filter(
    (x): x is string => Boolean(x),
  );
}
