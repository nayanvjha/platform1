import { MAX_LINE_RATE_PAISE } from './quotation-engine';
import { z } from './zod';

/**
 * What one kept design version costs, line by line, at the firm's own rates. Behind
 * `lab_cost_sheet`. Quantities come from the version, which never changes. A rate is the firm's for
 * this project, else the firm's for all its work, else Tatva's made-up example, and the line says
 * which. For staff only: no homeowner and no other firm ever reads it.
 */
export const CostRateFrom = z.enum([
  /** Typed for this project only. */
  'project',
  /** Typed for all work of the firm. */
  'firm',
  /** From the firm's short rate book, which the design was priced with. */
  'book',
  /** Made up by Tatva to show how it works. */
  'example',
  /** The quantity is known and no rate is. */
  'needed',
  /** The plan does not say how much there is, so no rate can price it. */
  'unknown',
]);
export type CostRateFrom = z.infer<typeof CostRateFrom>;

const paise = z.number().int().min(0);
const version = z.number().int().min(1).max(500);
/** What a rate is for: the item's words and unit, the same in every piece and version. */
export const CostRateKey = z.string().min(3).max(240);

/** The unit of one amount for a whole piece on one project, such as its screws and other small parts. */
export const COST_LOT = 'lot';

export const CostSheetLine = z
  .object({
    id: z.string().min(1).max(200),
    piece: z.string().min(1).max(80),
    item: z.string().min(1).max(240),
    rate_key: CostRateKey,
    /** In `unit`, exactly as it is multiplied: to two decimals, or as the firm rounds an area. */
    quantity: z.number().min(0).nullable(),
    unit: z.string().min(1).max(20),
    rate_paise: z.number().int().min(1).nullable(),
    amount_paise: paise.nullable(),
    from: CostRateFrom,
    /** Who set the rate and when, for the firm's own. */
    set_by: z.string().max(120).nullable(),
    set_at: z.iso.datetime({ offset: true }).nullable(),
    /** Where the quantity came from. */
    basis: z.string().max(300),
  })
  .strict()
  .refine((l) => (l.amount_paise === null) === (l.from === 'needed' || l.from === 'unknown'), {
    error: 'a line has an amount exactly when nothing is missing',
  });
export type CostSheetLine = z.infer<typeof CostSheetLine>;

export const CostSheet = z
  .object({
    version,
    title: z.string().max(400),
    /** Rates can be changed on the newest version only; the ones before it keep the rates they had. */
    newest: z.boolean(),
    /** How many versions the project has. */
    versions: version,
    lines: z.array(CostSheetLine).max(1_000),
    by_piece: z.array(z.object({ piece: z.string(), amount_paise: paise }).strict()),
    subtotal_paise: paise,
    gst_percent: z.number().min(0).max(40),
    gst_paise: paise,
    total_paise: paise,
    /** The part of the subtotal that stands on made-up rates. A firm's price has none. */
    example_paise: paise,
    example_lines: z.number().int().min(0),
    /** Named and left out of the total, never guessed. */
    left_out: z.array(z.string().max(300)),
    not_included: z.array(z.string().max(120)),
    budget_paise: paise.nullable(),
  })
  .strict()
  .refine((s) => s.subtotal_paise + s.gst_paise === s.total_paise, {
    error: 'the total is the lines and GST',
  });
export type CostSheet = z.infer<typeof CostSheet>;

/** Another board or finish for the whole design (the doors and the other pieces share a finish). */
export const CostSwap = z
  .object({ kind: z.enum(['board', 'finish']), id: z.string().min(1).max(40) })
  .strict();
export type CostSwap = z.infer<typeof CostSwap>;
export const CostSwapChoice = CostSwap.extend({
  name: z.string().min(1).max(80),
  /** What the design has today. */
  now: z.boolean(),
}).strict();
export type CostSwapChoice = z.infer<typeof CostSwapChoice>;

const CostTrySide = z
  .object({
    item: z.string(),
    quantity: z.number().min(0).nullable(),
    unit: z.string(),
    amount_paise: paise.nullable(),
    from: CostRateFrom,
  })
  .strict();
export type CostTrySide = z.infer<typeof CostTrySide>;

/** What a swap would do. Nothing is kept until it is made as a new version. */
export const CostTry = z
  .object({
    swap: CostSwap,
    from_name: z.string(),
    to_name: z.string(),
    /** Every line that is not the same; `from` or `to` is null for one that comes or goes. */
    lines: z.array(
      z
        .object({ piece: z.string(), from: CostTrySide.nullable(), to: CostTrySide.nullable() })
        .strict(),
    ),
    /** Null while a rate is missing: a price with a hole in it is not compared. */
    total_paise: paise.nullable(),
    difference_paise: z.number().int().nullable(),
    /** How many of the new lines stand on made-up rates. */
    example_lines: z.number().int().min(0),
    same: z.array(z.string()),
    not_known: z.array(z.string()),
  })
  .strict();
export type CostTry = z.infer<typeof CostTry>;

export const CostTryBody = z.object({ version, swap: CostSwap }).strict();
export type CostTryBody = z.infer<typeof CostTryBody>;
/** Makes the swap as a new version, if it still costs what the person saw. */
export const CostSwapMake = CostTryBody.extend({ total_paise: paise.nullable() }).strict();
export type CostSwapMake = z.infer<typeof CostSwapMake>;

/** What a change that waits for an answer would cost, as asked and in each other way offered. */
export const CostChange = z
  .object({
    /** The change this is about, so that a page never shows it beside another one. */
    change: z.string().min(1).max(200),
    ways: z
      .array(
        z
          .object({
            /** Null for the change as it was asked. */
            way: z.string().max(200).nullable(),
            /** Null while a rate is missing: a price with a hole in it is not compared. */
            total_paise: paise.nullable(),
            difference_paise: z.number().int().nullable(),
            example_lines: z.number().int().min(0),
          })
          .strict(),
      )
      .min(1)
      .max(20),
  })
  .strict();
export type CostChange = z.infer<typeof CostChange>;

export const CostSheetRead = z
  .object({ sheet: CostSheet, swaps: z.array(CostSwapChoice) })
  .strict();
export type CostSheetRead = z.infer<typeof CostSheetRead>;

/** Without a version, the one the project stands on now. */
export const CostSheetQuery = z
  .object({ version: z.coerce.number().pipe(version).optional() })
  .strict();
export type CostSheetQuery = z.infer<typeof CostSheetQuery>;

export const CostRatePut = z
  .object({
    version,
    rate_key: CostRateKey,
    /** For this project, or for all work of the firm from now on. */
    scope: z.enum(['project', 'firm']),
    /** Null takes the firm's own rate away again. */
    rate_paise: z.number().int().min(1).max(MAX_LINE_RATE_PAISE).nullable(),
    /** What the line showed, so that two people never overwrite each other unseen. */
    was_paise: z.number().int().min(1).nullable(),
  })
  .strict();
export type CostRatePut = z.infer<typeof CostRatePut>;
