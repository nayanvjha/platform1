import { Approval } from './approvals';
import { MeasurementState } from './design';
import { RequirementStatus } from './requirement-status';
import { z } from './zod';

/**
 * P2.3 (design parity 027): the Project Brain sheet. North Star section 4: the Brain "is a way of
 * reading and writing the existing project spine. It is not a new database and not a new service."
 * So this is a read-only synthesis computed on every read from records that already exist (the
 * requirement list with its Met, Open and Conflict statuses, the person confirmations, the
 * approvals record, the project's current plan, its rooms and finishes, and the accepted
 * estimates). Nothing here is stored and nothing here can be written.
 *
 * Rule 1 of the Brain: every fact carries one of the five evidence labels (V3 section 9). Rule 2:
 * every size carries its confidence (`MeasurementState`). Rule 3: a conflict is shown for a person
 * to resolve, never silently picked (the `attention` list).
 */
export const BrainEvidence = z.enum([
  'verified_source',
  'project_provided',
  'calculated',
  'inferred',
  'generated',
]);
export type BrainEvidence = z.infer<typeof BrainEvidence>;

/** The records a Brain read used, for the sheet's "Read from" line. */
export const BrainSource = z.enum([
  'brief',
  'requirements',
  'decisions',
  'approvals',
  'plan',
  'rooms',
  'finishes',
  'estimates',
  'remembered',
]);
export type BrainSource = z.infer<typeof BrainSource>;

const isoInstant = z.iso.datetime({ offset: false });

/** One fact in words, with its evidence label. `detail` is the supporting line, if any. */
export const BrainFact = z
  .object({
    key: z.string().min(1).max(120),
    text: z.string().min(1).max(300),
    detail: z.string().max(300).nullable(),
    evidence: BrainEvidence,
  })
  .strict();
export type BrainFact = z.infer<typeof BrainFact>;

/**
 * Something only a person can settle: a requirement in Conflict or Open, or a room on the plan
 * that has no closed outline and so no size. `resolve` names where it is settled: `brief` (the
 * requirement list, where the owner or the professional confirms) or `plan` (the plan viewer).
 */
export const BrainAttention = BrainFact.extend({
  kind: z.enum(['conflict', 'open', 'room_no_size']),
  resolve: z.enum(['brief', 'plan']),
}).strict();
export type BrainAttention = z.infer<typeof BrainAttention>;

/** "What you asked for": a requirement row with the status the plan's checks decide. */
export const BrainRequirement = BrainFact.extend({ status: RequirementStatus }).strict();
export type BrainRequirement = z.infer<typeof BrainRequirement>;

/**
 * "Decisions": a person's confirmation of a requirement on a named plan version (`confirmation`,
 * with who and which version), or a decision the caller asked Tatva AI to remember in a linked
 * workspace chat (`remembered`, AI3-06 `design_project_memory`: approved by the member, the
 * caller's own rows only, read only while `features.ai_workspace` and `features.ai_project_chat`
 * are on). A decision record with alternatives and reasons does not exist yet (North Star 4).
 */
export const BrainDecision = z
  .object({
    key: z.string().min(1).max(80),
    source: z.enum(['confirmation', 'remembered']),
    label: z.string().min(1).max(300),
    by_name: z.string().max(120).nullable(),
    version: z.number().int().min(1).nullable(),
    at: z.string().max(40),
    evidence: z.literal('project_provided'),
  })
  .strict();
export type BrainDecision = z.infer<typeof BrainDecision>;

/** A room on the current plan with its floor area (calculated) and how sure its size is. */
export const BrainRoom = BrainFact.extend({
  floor_area_mm2: z.number().int().min(0).nullable(),
  size: MeasurementState.nullable(),
}).strict();
export type BrainRoom = z.infer<typeof BrainRoom>;

export const ProjectBrain = z
  .object({
    project_id: z.uuid(),
    project_name: z.string().min(1).max(120),
    generated_at: isoInstant,
    /** The plan every plan-derived section was read from (the project's most recent live plan). */
    plan_id: z.uuid().nullable(),
    plan_version: z.number().int().min(1).nullable(),
    plan_title: z.string().max(120).nullable(),
    sources: z.array(BrainSource).max(12),
    attention: z.array(BrainAttention).max(400),
    asked: z.array(BrainRequirement).max(40),
    decisions: z.array(BrainDecision).max(60),
    /** Null while `features.project_spine` is off (the approvals record is a spine route). */
    approvals: z.array(Approval).max(200).nullable(),
    finishes: z.array(BrainFact).max(100),
    constraints: z.array(BrainFact).max(40),
    rooms: z.array(BrainRoom).max(300),
  })
  .strict();
export type ProjectBrain = z.infer<typeof ProjectBrain>;
