import { CostChange, CostRateKey, CostSheet, CostSwap, CostTry } from './cost-sheet';
import {
  FirmRateRow,
  RATE_FILE_MAX_ROWS,
  RateFileCheck,
  RateFileColumns,
  RateFileDefaults,
  RateRowDecision,
} from './firm-rates';
import { IntelligenceProject, IntelligenceVersion } from './intelligence';
import { ProposalContent } from './proposal';
import { z } from './zod';

/**
 * What Tatva's server asks its private engine about prices, and what it answers. Shapes only: how a
 * price is worked out is not written here. None of this is a public route.
 */
export const CostItemRate = z
  .object({
    rate_key: CostRateKey,
    scope: z.enum(['project', 'firm']),
    /** Null: the firm took its rate away again. */
    rate_paise: z.number().int().min(1).nullable(),
    set_by: z.string().nullable(),
    set_at: z.string(),
  })
  .strict();
export type CostItemRate = z.infer<typeof CostItemRate>;

const rates = z.array(CostItemRate).max(20_000);
const more = z
  .object({
    newest: z.boolean(),
    versions: z.number().int().min(1),
    budget_paise: z.number().int().min(0).nullable(),
  })
  .strict();
const one = { version: IntelligenceVersion, rates, more };

export const CostAsk = z.discriminatedUnion('do', [
  z.object({ do: z.literal('sheet'), ...one }).strict(),
  z.object({ do: z.literal('try'), ...one, swap: CostSwap }).strict(),
  /** What the change that waits in this project would cost, at the rates of its design and today's. */
  z
    .object({
      do: z.literal('change'),
      project: IntelligenceProject,
      now: rates,
      then: rates,
      more,
    })
    .strict(),
  z.object({ do: z.literal('swap'), project: IntelligenceProject, swap: CostSwap }).strict(),
  z.object({ do: z.literal('proposal'), ...one, title: z.string().min(1).max(400) }).strict(),
]);
export type CostAsk = z.infer<typeof CostAsk>;

export const CostTryDone = z.object({ tried: CostTry.nullable() }).strict();
export const CostChangeDone = z.object({ price: CostChange.nullable() }).strict();
/** Null: the change cannot be made on this design. */
export const CostSwapDone = z.object({ project: IntelligenceProject.nullable() }).strict();
export const ProposalWork = z
  .object({
    sheet: CostSheet,
    content: ProposalContent,
    /** Rules the plan breaks, in words. */
    problems: z.array(z.string()),
    /** What does not stop it and is worth a look. */
    advice: z.array(z.string()),
  })
  .strict();
export type ProposalWork = z.infer<typeof ProposalWork>;

/** One cell of a rate file, with what its look in the file says about it. */
export const RateSheetCell = z
  .object({
    text: z.string(),
    number: z.boolean().optional(),
    formula: z.boolean().optional(),
    error: z.boolean().optional(),
    date: z.boolean().optional(),
    percent: z.boolean().optional(),
    struck: z.boolean().optional(),
    foreign: z.boolean().optional(),
    shown_as: z.string().optional(),
    unseen: z.boolean().optional(),
    comment: z.string().optional(),
    merged: z.string().optional(),
  })
  .strict();
export type RateSheetCell = z.infer<typeof RateSheetCell>;

export const RateFileAsk = z.discriminatedUnion('do', [
  z
    .object({
      do: z.literal('check'),
      sheet: z
        .object({
          rows: z.array(
            z
              .object({
                line: z.number().int().min(1),
                hidden: z.boolean(),
                cells: z.array(RateSheetCell),
              })
              .strict(),
          ),
          hidden_columns: z.array(z.number().int().min(0)),
        })
        .strict(),
      header_row: z.number().int().min(1).nullable().optional(),
      columns: RateFileColumns.optional(),
      defaults: RateFileDefaults.optional(),
      decisions: z.array(RateRowDecision).max(RATE_FILE_MAX_ROWS).optional(),
      /** The rates of the version in use, before GST, by their item. */
      previous: z.array(z.tuple([z.string(), z.number().int()])),
    })
    .strict(),
  z.object({ do: z.literal('csv'), rows: z.array(FirmRateRow) }).strict(),
]);
export type RateFileAsk = z.infer<typeof RateFileAsk>;

export const RateFileRead = z
  .object({
    ...RateFileCheck.omit({
      file_name: true,
      sha256: true,
      sheets: true,
      sheet: true,
      same_file_version: true,
      latest_version: true,
    }).shape,
    /** What each row is the rate of, in the order of `rows`; null while its unit is not known. */
    keys: z.array(z.string().nullable()),
  })
  .strict();
export type RateFileRead = z.infer<typeof RateFileRead>;
export const RateFileCsv = z.object({ csv: z.string() }).strict();
