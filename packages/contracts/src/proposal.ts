import { PlanScene } from './plan';
import { GstStateCode } from './quotation-engine';
import { Money, QuoteDocument } from './quotation-studio';
import { z } from './zod';

/**
 * A firm's proposal, made from one kept design version, and its client's answer. Behind
 * `lab_proposal`. It is a final version of the job's quote with what it was made from beside it, so
 * the plan, the scope and the price are one thing with one fingerprint. Tatva sends nothing: the firm
 * passes the private link on itself.
 */
const paise = z.number().int().min(0);
const version = z.number().int().min(1).max(500);
const text = (max: number) => z.string().trim().max(max);
export const ProposalFingerprint = z.string().regex(/^[0-9a-f]{64}$/);

/** What a client reads of one design version. Never a rate, a quantity behind a price or a margin. */
export const ProposalContent = z
  .object({
    title: z.string().min(1).max(120),
    pieces: z
      .array(
        z
          .object({
            piece: z.string().min(1).max(80),
            /** What it is: sizes, material, what is inside. */
            facts: z.array(z.string().min(1).max(200)).max(12),
            /** Before GST. */
            amount_paise: paise,
          })
          .strict(),
      )
      .min(1)
      .max(40),
    /** Parts of these pieces that the price does not count. */
    left_out: z.array(z.string().max(300)).max(60),
    not_included: z.array(z.string().max(120)).max(40),
    /** The plan as it is drawn, without anybody's notes. */
    plan: PlanScene,
  })
  .strict();
export type ProposalContent = z.infer<typeof ProposalContent>;

export const PROPOSAL_BLOCKERS = [
  'example_rates',
  'rate_needed',
  'plan_problem',
  'change_waiting',
  'business_details',
  'gstin',
] as const;
export const ProposalBlocker = z
  .object({
    code: z.enum(PROPOSAL_BLOCKERS),
    /** How many lines or problems, where that says something. */
    count: z.number().int().min(1).optional(),
    /** The first problem of the plan, in words. */
    detail: z.string().max(400).optional(),
  })
  .strict();
export type ProposalBlocker = z.infer<typeof ProposalBlocker>;

/**
 * `open`: the client can answer. `agreed`: they said yes, or the firm recorded it. `broken`: it is no
 * longer what was sent, which must never happen, so nobody can agree to it.
 */
export const ProposalState = z.enum(['open', 'agreed', 'expired', 'replaced', 'broken']);
export type ProposalState = z.infer<typeof ProposalState>;

export const ProposalAnswer = z
  .object({
    kind: z.enum(['approved', 'change']),
    /** As typed by whoever held the link. */
    name: z.string(),
    note: z.string().nullable(),
    at: z.iso.datetime({ offset: true }),
  })
  .strict();
export type ProposalAnswer = z.infer<typeof ProposalAnswer>;

/** One piece that is not the same; `from` or `to` is null for one that comes or goes. */
const side = z.object({ facts: z.array(z.string()), amount_paise: paise }).strict();
export const ProposalChange = z
  .object({ piece: z.string(), from: side.nullable(), to: side.nullable() })
  .strict();
export type ProposalChange = z.infer<typeof ProposalChange>;
export const ProposalDifference = z
  .object({
    /** The version that was agreed. */
    version,
    changes: z.array(ProposalChange),
    same: z.array(z.string()),
    from_total: Money,
    to_total: Money,
    /** To the rupee, GST included; negative when it costs less. */
    difference: Money,
  })
  .strict();
export type ProposalDifference = z.infer<typeof ProposalDifference>;

export const ProposalSummary = z
  .object({
    version,
    design_version: version,
    state: ProposalState,
    quote_number: z.string().nullable(),
    total: Money,
    fingerprint: ProposalFingerprint,
    made_at: z.iso.datetime({ offset: true }),
    valid_until: z.iso.date().nullable(),
    answers: z.array(ProposalAnswer),
    /** The firm wrote the agreement down itself; nobody answered on the link. */
    recorded_by_firm: z.boolean(),
    /** The firm's own check, without which no client gets it. Null where no check is asked for. */
    check: z.enum(['needed', 'right', 'wrong']).nullable(),
  })
  .strict();
export type ProposalSummary = z.infer<typeof ProposalSummary>;

/** What staff see before and after a proposal is made. */
export const ProposalDesk = z
  .object({
    /** The design as it stands now, as the client would read it. */
    now: z
      .object({
        design_version: version,
        content: ProposalContent,
        subtotal: Money,
        gst_percent: z.number(),
        total: Money,
      })
      .strict(),
    blockers: z.array(ProposalBlocker),
    /** Checks of the plan that stop nothing. The firm reads them; the client does not. */
    look_at: z.array(z.string().max(400)).max(60),
    /** Null until the first proposal of this design ties it to a job. */
    job: z.object({ id: z.uuid(), title: z.string(), client: z.string() }).strict().nullable(),
    /** Newest first. */
    proposals: z.array(ProposalSummary),
    /** The proposal that says exactly what the design says now, if there is one. */
    current: version.nullable(),
    /** Set when something was agreed and the design or its price is no longer that. */
    since_agreed: ProposalDifference.nullable(),
    state_code: GstStateCode.nullable(),
    /** Of the newest proposal, to start the next one from. */
    payment_terms: z.string(),
  })
  .strict();
export type ProposalDesk = z.infer<typeof ProposalDesk>;

export const ProposalMake = z
  .object({
    design_version: version,
    /** What the person read, so that a rate changed meanwhile is never sent unseen. */
    total_paise: paise,
    job_id: z.uuid(),
    valid_until: z.iso.date(),
    payment_terms: text(2000),
    place_of_supply_state_code: GstStateCode,
    /** Needed from the second version on. */
    change_reason: text(280).min(5).optional(),
  })
  .strict();
export type ProposalMake = z.infer<typeof ProposalMake>;

/** What the holder of the private link reads. */
export const ProposalView = z
  .object({
    document: QuoteDocument,
    content: ProposalContent,
    fingerprint: ProposalFingerprint,
    state: ProposalState,
    answers: z.array(ProposalAnswer),
    recorded_by_firm: z.boolean(),
    /** Against what was agreed before; null for a first proposal. */
    since_agreed: ProposalDifference.nullable(),
  })
  .strict();
export type ProposalView = z.infer<typeof ProposalView>;

const who = { fingerprint: ProposalFingerprint, name: text(80).min(1) };
export const ProposalAnswerBody = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('approved'), ...who, total_paise: paise }).strict(),
  z.object({ kind: z.literal('change'), ...who, note: text(1000).min(1) }).strict(),
]);
export type ProposalAnswerBody = z.infer<typeof ProposalAnswerBody>;

/** Piece by piece, so that a client who agreed once reads only what is not the same. */
export function proposalChanges(
  was: ProposalContent,
  now: ProposalContent,
): { changes: ProposalChange[]; same: string[] } {
  const side = (c: ProposalContent, piece: string) => {
    const p = c.pieces.find((x) => x.piece === piece);
    return p ? { facts: p.facts, amount_paise: p.amount_paise } : null;
  };
  const changes: ProposalChange[] = [];
  const same: string[] = [];
  for (const piece of new Set([...was.pieces, ...now.pieces].map((p) => p.piece))) {
    const c = { piece, from: side(was, piece), to: side(now, piece) };
    if (JSON.stringify(c.from) === JSON.stringify(c.to)) same.push(piece);
    else changes.push(c);
  }
  return { changes, same };
}
