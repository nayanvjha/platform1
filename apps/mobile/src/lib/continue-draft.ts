import { useEffect, useState } from 'react';
import { z } from 'zod';
import { featureOn, useFeatures } from './features';
import { cacheScope, dropCache, readCache, writeCache } from './offline-cache';
import { useReloadOnReturn } from './reload-on-return';

/** INT-08 FR-4: how long Home offers unsent words back. */
const DRAFT_DAYS = 7;

const Draft = z.object({ id: z.string(), name: z.string() });
export type DraftKind = 'quote' | 'enquiry';
const keyOf = (kind: DraftKind) => `continue-draft-${kind}`;

/** The one last typed, for each kind. In memory: which one the note is about, to forget only that. */
const noted: Partial<Record<DraftKind, string>> = {};

/** A quote (its job) or an enquiry (the professional's page) has words that were not sent. */
export function noteDraft(kind: DraftKind, id: string, name: string): void {
  noted[kind] = id;
  writeCache(keyOf(kind), { id, name });
}

/** Sent, saved or discarded. Another draft of the same kind keeps its note. */
export function forgetDraft(kind: DraftKind, id: string): void {
  if (noted[kind] === id) {
    delete noted[kind];
    dropCache(keyOf(kind));
    return;
  }
  const who = cacheScope();
  void read(kind).then((d) => {
    if (d?.id === id && cacheScope() === who) dropCache(keyOf(kind));
  });
}

const read = (kind: DraftKind) =>
  readCache(keyOf(kind), Draft, Date.now(), cacheScope(), DRAFT_DAYS * 86_400_000).then(
    (c) => c?.value ?? null,
  );

/** The draft Home offers to continue; read again on coming back to Home. */
export function useContinueDraft(kind: DraftKind) {
  const on = featureOn(useFeatures(), 'mvx_journey_notices');
  const [draft, setDraft] = useState<z.infer<typeof Draft> | null>(null);
  const [returns, setReturns] = useState(0);
  useReloadOnReturn(() => setReturns((n) => n + 1));
  useEffect(() => {
    if (!on) return;
    let live = true;
    void read(kind).then((d) => {
      if (live) setDraft(d);
    });
    return () => {
      live = false;
    };
  }, [kind, on, returns]);
  /** Hides the chip only: the words stay where they were typed. */
  const dismiss = () => {
    if (draft) forgetDraft(kind, draft.id);
    setDraft(null);
  };
  return { draft: on ? draft : null, dismiss };
}
