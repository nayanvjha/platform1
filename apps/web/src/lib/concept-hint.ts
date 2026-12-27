import { loadSavedLinks } from './from-boards';

/**
 * PT-04 FR-9 on the web: after the fifth thing in a board that is in a home project, the save adds
 * one line, at most once per board. Board ids only are kept, in this browser; another browser may
 * show it again, which is harmless.
 */
export const CONCEPT_AT = 5;
const KEY = 'tatva.save.concept-hint';
/** The oldest boards fall off first. */
const KEEP = 40;

function shown(): string[] {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** The project to open when the line is due, else null: not known to be in one, say nothing. */
export async function conceptProject(boardId: string, itemCount: number): Promise<string | null> {
  if (itemCount < CONCEPT_AT || shown().includes(boardId)) return null;
  return (await loadSavedLinks())?.byBoard.get(boardId)?.[0]?.projectId ?? null;
}

export function conceptShown(boardId: string): void {
  try {
    const before = shown().filter((id) => id !== boardId);
    window.localStorage.setItem(KEY, JSON.stringify([...before, boardId].slice(-KEEP)));
  } catch {
    // It may show once more.
  }
}
