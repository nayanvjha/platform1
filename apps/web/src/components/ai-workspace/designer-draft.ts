import { DESIGNER_STEPS, draftLive } from '@tatva/contracts';
import { z } from 'zod';
import { DESIGNER_DRAFT_KEY } from './paths';

/**
 * AI-01 FR-8 on the web: which design and step to resume, for 24 hours. Only the design's id and the
 * step are kept in the browser; the choices themselves stay on the server, for their owner only.
 */
const Stored = z
  .object({ project_id: z.uuid(), step: z.enum(DESIGNER_STEPS), saved_at: z.string() })
  .strict();
export type StoredDesigner = z.infer<typeof Stored>;

export function readDesignerDraft(): StoredDesigner | null {
  try {
    const raw = localStorage.getItem(DESIGNER_DRAFT_KEY);
    if (!raw) return null;
    const d = Stored.safeParse(JSON.parse(raw));
    if (d.success && draftLive(d.data.saved_at)) return d.data;
    localStorage.removeItem(DESIGNER_DRAFT_KEY);
  } catch {
    // Storage refused or unreadable: there is nothing to resume.
  }
  return null;
}

export function writeDesignerDraft(d: Omit<StoredDesigner, 'saved_at'>): void {
  try {
    localStorage.setItem(
      DESIGNER_DRAFT_KEY,
      JSON.stringify({ ...d, saved_at: new Date().toISOString() }),
    );
  } catch {
    // Storage refused (private window): the design itself is still saved on the server.
  }
}

export function dropDesignerDraft(): void {
  try {
    localStorage.removeItem(DESIGNER_DRAFT_KEY);
  } catch {
    // Nothing to drop.
  }
}
