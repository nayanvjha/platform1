import type { DraftFeeOption, QuoteDraft, QuoteDraftBody } from '@tatva/contracts';
import { File, Paths } from 'expo-file-system';
import { z } from 'zod';
import { forgetDraft, noteDraft } from './continue-draft';
import { cacheFileName, dropCache, readCache, writeCache } from './offline-cache';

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

/**
 * "What changed in this version". Tatva takes it only with the send, so until then this phone keeps
 * it, for this account and this version, and sign-out removes it with the other copies.
 */
const REASON_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const reasonKey = (jobId: string, version: number) => `quote-reason:${jobId}:${version}`;
export const quoteReason = {
  read: async (jobId: string, version: number): Promise<string> =>
    (await readCache(reasonKey(jobId, version), z.string(), Date.now(), undefined, REASON_TTL_MS))
      ?.value ?? '',
  write: (jobId: string, version: number, text: string): void =>
    writeCache(reasonKey(jobId, version), text),
  clear: (jobId: string, version: number): void => dropCache(reasonKey(jobId, version)),
};

/** Whether Tatva's copy is still the one the kept work was typed over. */
export const sameBase = (kept: KeptQuote, now: QuoteDraft): boolean =>
  kept.draft.version === now.version &&
  JSON.stringify([kept.draft.body, kept.draft.fee_options]) ===
    JSON.stringify([now.body, now.fee_options]);

/**
 * One visit's copy on the phone. It is always kept against Tatva's copy as last read, so work typed
 * after a save is never taken for a change made somewhere else on the next visit.
 */
export function quoteKeeper(jobId: string, opened: QuoteDraft) {
  let base = opened;
  let typed: Omit<KeptQuote, 'draft'> | null = null;
  let left = false;
  return {
    /** False when the phone could not keep it. */
    keep(body: QuoteDraftBody, fees: DraftFeeOption[]): boolean {
      typed = { body, fees };
      return quoteDraftStore.write(jobId, { draft: base, ...typed });
    },
    /** Everything typed has reached Tatva. */
    saved(): void {
      typed = null;
      quoteDraftStore.clear(jobId);
    },
    /** Tatva's copy, read again after a save. */
    reread(now: QuoteDraft): void {
      if (left) return;
      base = now;
      if (typed) quoteDraftStore.write(jobId, { draft: base, ...typed });
    },
    enter(): () => void {
      left = false;
      return () => {
        left = true;
      };
    },
  };
}
