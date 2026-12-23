import type { DraftFeeOption, QuoteDraft, QuoteDraftBody } from '@tatva/contracts';
import { File, Paths } from 'expo-file-system';
import { z } from 'zod';
import { forgetDraft, noteDraft } from './continue-draft';
import { cacheFileName } from './offline-cache';

/** What was typed and has not reached Tatva, with the draft it was typed over. */
export interface KeptQuote {
  /** The draft as Tatva last sent it, so the builder opens without a connection. */
  draft: QuoteDraft;
  body: QuoteDraftBody;
  fees: DraftFeeOption[];
}

/** Only the shape is checked: a half-typed date is still the person's work. */
const Shape = z.object({
  draft: z.looseObject({ version: z.number(), body: z.object({}).loose() }),
  body: z.looseObject({ lines: z.array(z.unknown()), milestones: z.array(z.unknown()) }),
  fees: z.array(z.unknown()),
});

/** Named for the account too: two people may use one phone. Counted and removed by `kept-work.ts`. */
const fileOf = (jobId: string) =>
  new File(Paths.document, cacheFileName(`quotedraft:${jobId}`).replace('discovery', 'quotedraft'));

export const quoteDraftStore = {
  async read(jobId: string): Promise<KeptQuote | null> {
    try {
      const file = fileOf(jobId);
      if (!file.exists) return null;
      const kept = Shape.safeParse(JSON.parse(await file.text()));
      return kept.success ? (kept.data as unknown as KeptQuote) : null;
    } catch {
      return null;
    }
  },
  /** False when the phone could not keep it: the page then says so instead of "kept". */
  write(jobId: string, kept: KeptQuote): boolean {
    try {
      const file = fileOf(jobId);
      if (!file.exists) file.create();
      file.write(JSON.stringify(kept));
      noteDraft('quote', jobId, kept.draft.client_name);
      return true;
    } catch {
      return false;
    }
  },
  clear(jobId: string): void {
    forgetDraft('quote', jobId);
    try {
      const file = fileOf(jobId);
      if (file.exists) file.delete();
    } catch {
      // Nothing to clear.
    }
  },
};

/** Whether Tatva's copy is still the one the kept work was typed over. */
export const sameBase = (kept: KeptQuote, now: QuoteDraft): boolean =>
  kept.draft.version === now.version &&
  JSON.stringify([kept.draft.body, kept.draft.fee_options]) ===
    JSON.stringify([now.body, now.fee_options]);
