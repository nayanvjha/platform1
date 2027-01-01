import { ConsultationCreate } from './consultation';
import { IntelligenceVersion } from './intelligence';
import { PlanScene } from './plan';
import { z } from './zod';

/**
 * A homeowner sends one designed room to a professional (`lab_send_room`), and sees whether
 * a quotation covers what was planned (`lab_quote_check`). Nothing is shared before a yes: the
 * person reads the very content that will be shared, and the yes names its fingerprint.
 */
const paise = z.number().int().min(0);
const version = z.number().int().min(1).max(500);
const fingerprint = z.string().regex(/^[0-9a-f]{64}$/);

/** What the professional can read, and all of it. Prices and the budget only when they were ticked. */
export const RoomShareContent = z
  .object({
    title: z.string().min(1).max(120),
    version,
    pieces: z
      .array(
        z
          .object({
            piece: z.string().min(1).max(80),
            facts: z.array(z.string().max(300)).max(20),
            amount_paise: paise.nullable(),
          })
          .strict(),
      )
      .max(60),
    /** With GST, at Tatva's example rates. Null when the price is not shared. */
    total_paise: paise.nullable(),
    budget_paise: paise.nullable(),
    /** What the plan does not count or price. */
    not_included: z.array(z.string().max(300)).max(60),
    finish: z.string().max(40),
    plan: PlanScene,
  })
  .strict();
export type RoomShareContent = z.infer<typeof RoomShareContent>;

const choice = { version, with_price: z.boolean(), with_budget: z.boolean() };
/** The engine's side of a preview. Not a public route. */
export const RoomShareAsk = z
  .object({
    version: IntelligenceVersion,
    with_price: z.boolean(),
    budget_paise: paise.nullable(),
  })
  .strict();
export type RoomShareAsk = z.infer<typeof RoomShareAsk>;

const flag = z.enum(['yes', 'no']);
export const RoomSharePreviewQuery = z
  .object({ version: z.coerce.number().pipe(version), price: flag, budget: flag })
  .strict();
export type RoomSharePreviewQuery = z.infer<typeof RoomSharePreviewQuery>;
export const RoomSharePreview = z
  .object({
    content: RoomShareContent,
    fingerprint,
    /** The budget the person gave for this room, so that they can choose to share it. */
    budget_known: z.boolean(),
  })
  .strict();
export type RoomSharePreview = z.infer<typeof RoomSharePreview>;

/** The room that goes with a consultation request: the version, the ticks, and what was read. */
export const RoomShareSend = z.object({ room_id: z.uuid(), ...choice, fingerprint }).strict();
export type RoomShareSend = z.infer<typeof RoomShareSend>;
/** `POST /home-rooms/{id}/send`: the request and the room go together, or neither goes. */
export const RoomSend = z
  .object({ consultation: ConsultationCreate, share: RoomShareSend })
  .strict();
export type RoomSend = z.infer<typeof RoomSend>;

/** A room shared in a conversation, for either side. `content` is null once it was taken back. */
export const SharedRoom = z
  .object({
    id: z.uuid(),
    shared_at: z.string(),
    withdrawn_at: z.string().nullable(),
    /** The reader shared it, so they can take it back here too. */
    mine: z.boolean(),
    content: RoomShareContent.nullable(),
  })
  .strict()
  .refine((s) => (s.content === null) === (s.withdrawn_at !== null), {
    error: 'a room taken back has no content',
  });
export type SharedRoom = z.infer<typeof SharedRoom>;
export const SharedRooms = z.object({ data: z.array(SharedRoom) }).strict();
export type SharedRooms = z.infer<typeof SharedRooms>;

/** The owner's list of who has the room. */
export const RoomShare = z
  .object({
    id: z.uuid(),
    conversation_id: z.uuid(),
    professional: z.string().nullable(),
    version,
    with_price: z.boolean(),
    with_budget: z.boolean(),
    shared_at: z.string(),
    withdrawn_at: z.string().nullable(),
  })
  .strict();
export type RoomShare = z.infer<typeof RoomShare>;
export const RoomShareList = z.object({ data: z.array(RoomShare) }).strict();
export type RoomShareList = z.infer<typeof RoomShareList>;

// -- a quotation beside the plan ----------------------------------------------------------------

/** What a line of a quotation is for. The first five are what a room here can plan. */
export const QuotedThing = z.enum([
  'wardrobe',
  'bed',
  'study_table',
  'storage',
  'painting',
  /** Work or things the plan does not have. */
  'other',
  /** A heading, a total or a tax line. */
  'not_work',
]);
export type QuotedThing = z.infer<typeof QuotedThing>;
export const QUOTED_THING_LABEL: Record<QuotedThing, string> = {
  wardrobe: 'Wardrobe',
  bed: 'Bed',
  study_table: 'Study table',
  storage: 'Storage shelves',
  painting: 'Painting',
  other: 'Something not in my plan',
  not_work: 'A heading, a total or tax',
};

/** What a line is: the pieces it is for, and whether it says that they are not in the price. */
export const QuoteLineIs = z
  .object({ things: z.array(QuotedThing).min(1).max(7), left_out: z.boolean() })
  .strict()
  .refine((v) => new Set(v.things).size === v.things.length, { message: 'repeated_thing' });
export type QuoteLineIs = z.infer<typeof QuoteLineIs>;

export const QuoteLineIn = z
  .object({
    id: z.string().min(1).max(60),
    text: z.string().trim().min(1).max(700),
    quantity: z.number().min(0).max(10_000_000).nullable(),
    /** As the quotation writes it, for example "sq ft". */
    unit: z.string().max(40).nullable(),
    amount_paise: paise.nullable(),
    /** The person's own word for what this line is. Without it the line is not checked. */
    is: QuoteLineIs.nullable(),
  })
  .strict();
export type QuoteLineIn = z.infer<typeof QuoteLineIn>;
export const QUOTE_CHECK_LINES_MAX = 300;
const lines = z
  .array(QuoteLineIn)
  .min(1)
  .max(QUOTE_CHECK_LINES_MAX)
  .refine((l) => new Set(l.map((x) => x.id)).size === l.length, { message: 'repeated_id' });

export const QuoteCheckBody = z.object({ version, lines }).strict();
export type QuoteCheckBody = z.infer<typeof QuoteCheckBody>;
export const QuoteCheckAsk = z.object({ version: IntelligenceVersion, lines }).strict();
export type QuoteCheckAsk = z.infer<typeof QuoteCheckAsk>;

/** One thing the plan says about a piece, beside what the quotation says. */
export const QuoteFactState = z.enum([
  'same',
  /** Within the rounding of a size given in feet, or of an area. */
  'close',
  'differs',
  'not_said',
  /** The quotation says something about it that cannot be compared with certainty. */
  'unclear',
]);
export type QuoteFactState = z.infer<typeof QuoteFactState>;
export const QuoteFact = z
  .object({
    what: z.string().max(60),
    plan: z.string().max(300),
    quotation: z.string().max(300).nullable(),
    state: QuoteFactState,
  })
  .strict()
  .refine((f) => (f.quotation === null) === (f.state === 'not_said'), {
    error: 'a fact that was not said has no words',
  });
export type QuoteFact = z.infer<typeof QuoteFact>;

export const QuotePieceState = z.enum([
  'matches',
  /** Nothing read differs, and something said about it could not be read with certainty. */
  'partly',
  'differs',
  /** On the quotation, and nothing on it can be compared. */
  'named',
  /** The quotation itself says that this is not in it. */
  'left_out',
  /** On no line, and the person said of every line what it is. */
  'missing',
  /** On no line yet, while other lines were not checked. Never called missing. */
  'not_sure',
]);
export type QuotePieceState = z.infer<typeof QuotePieceState>;

export const QuoteCheckResult = z
  .object({
    pieces: z.array(
      z
        .object({
          piece: z.string().max(80),
          thing: QuotedThing,
          state: QuotePieceState,
          lines: z.array(z.string()),
          facts: z.array(QuoteFact),
          /** At Tatva's example rates, before GST. */
          plan_paise: paise,
          /** Null when a line of it has no amount, or is for more than this piece. */
          quotation_paise: paise.nullable(),
        })
        .strict(),
    ),
    /** Quoted and not in the plan. */
    extra: z.array(z.string()),
    /** Lines the person has not said what they are. */
    not_checked: z.array(z.string()),
    /**
     * What Tatva takes a line for, to save the person the choice. Never counted until they say so.
     */
    guesses: z.array(z.object({ line: z.string(), is: QuoteLineIs }).strict()),
    /**
     * Lines whose words do not fit what the person said: they speak of leaving something out, or
     * name another thing (`things`). A question to the person. Nothing is changed by it.
     */
    look_again: z.array(
      z
        .object({
          line: z.string(),
          why: z.enum(['left_out', 'names']),
          things: z.array(QuotedThing).max(7),
        })
        .strict(),
    ),
    /** Headings, totals and tax. */
    not_work: z.array(z.string()),
    /** Left out of the plan's price, and on no line that was read: worth asking about. */
    ask_about: z.array(z.string().max(300)),
  })
  .strict()
  .refine((r) => r.not_checked.length === 0 || r.pieces.every((p) => p.state !== 'missing'), {
    error: 'nothing is missing while a line is not checked',
  });
export type QuoteCheckResult = z.infer<typeof QuoteCheckResult>;
