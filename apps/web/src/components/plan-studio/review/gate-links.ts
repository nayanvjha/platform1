/**
 * PS-05 (section 6): where a refused step leads from a page of its own (the approval pages), as
 * addresses: the homeowner to the plan editor, the reviewer to their workspace. Only plan element
 * ids are in the address, never a person's words.
 */
const ID = /^[\w:.-]{1,80}$/;
const MAX_IDS = 50;

const withLook = (path: string, ids: readonly string[], first: '?' | '&') => {
  const keep = ids.filter((id) => ID.test(id)).slice(0, MAX_IDS);
  return `${path}${first}checks=1${keep.length ? `&show=${keep.map(encodeURIComponent).join(',')}` : ''}`;
};

export interface GateHrefs {
  /** The Checks list. */
  checks: string;
  /** The Checks list with these elements picked. */
  show: (elementIds: readonly string[]) => string;
}

export function ownerGateHrefs(planId: string): GateHrefs {
  const path = `/studio/plan?plan=${encodeURIComponent(planId)}`;
  return { checks: withLook(path, [], '&'), show: (ids) => withLook(path, ids, '&') };
}

export function reviewerGateHrefs(reviewId: string): GateHrefs {
  const path = `/studio/plan/review/${encodeURIComponent(reviewId)}`;
  return { checks: withLook(path, [], '?'), show: (ids) => withLook(path, ids, '?') };
}

/** What such an address asks for: the element ids to pick, or null when it asks for nothing. */
export function lookFromSearch(search: string): string[] | null {
  const q = new URLSearchParams(search);
  if (q.get('checks') !== '1') return null;
  return (q.get('show') ?? '')
    .split(',')
    .filter((id) => ID.test(id))
    .slice(0, MAX_IDS);
}
