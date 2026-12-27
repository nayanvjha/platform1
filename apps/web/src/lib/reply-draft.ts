/**
 * UX-08 FR-9: a reply that is not sent yet stays in this browser tab (session storage, so a shared
 * computer forgets it with the tab), with the id the server uses to ignore a repeat send. The id
 * belongs to the words: a retry reuses it, changed words get a new one.
 */
export interface ReplyDraft {
  body: string;
  id: string;
}

const PREFIX = 'tatva.reply.';
/** The sentence for Tatva AI typed on Home, and the project chosen at the plan start. */
const OTHERS = ['tatva.designer.brief', 'tatva.plans.upload-project.v1'];

export function readDraft(conversationId: string): ReplyDraft | null {
  try {
    const v = JSON.parse(
      window.sessionStorage.getItem(PREFIX + conversationId) ?? 'null',
    ) as Partial<ReplyDraft> | null;
    return typeof v?.body === 'string' && typeof v.id === 'string'
      ? { body: v.body, id: v.id }
      : null;
  } catch {
    return null;
  }
}

export function writeDraft(conversationId: string, draft: ReplyDraft | null): void {
  try {
    if (draft?.body) window.sessionStorage.setItem(PREFIX + conversationId, JSON.stringify(draft));
    else window.sessionStorage.removeItem(PREFIX + conversationId);
  } catch {
    // Storage is full or blocked: the words still stay in the box.
  }
}

/** Sign-out: no one else at this computer reads what was being written or chosen. */
export function clearDrafts(): void {
  try {
    for (const k of Object.keys(window.sessionStorage))
      if (k.startsWith(PREFIX) || OTHERS.includes(k)) window.sessionStorage.removeItem(k);
  } catch {
    // Nothing to clear where storage is blocked.
  }
}
