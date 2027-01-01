import type { WorkspaceProject } from './workspace';

/**
 * AI-08 (walk step 6): which picture a design opens on, when the member has picked none on this visit.
 * It is the version in use, shown as its look when it is a kept look. Looks made after that version come
 * first (null: the newest look), so a new set of looks is never hidden behind an older version.
 */
export type ShownDesign =
  { kind: 'concept'; runId: string; outputId: string } | { kind: 'version'; versionId: string };

export function designInUse(
  p: Pick<WorkspaceProject, 'runs' | 'versions' | 'current_version_id'>,
): ShownDesign | null {
  const current = p.versions.find((v) => v.id === p.current_version_id);
  if (!current || current.kind === 'original') return null;
  const newest = [...p.runs].sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  const newer = newest && Date.parse(newest.created_at) > Date.parse(current.created_at);
  if (newer && newest.concepts.some((x) => x.file_id !== null)) return null;
  for (const run of p.runs)
    for (const x of run.concepts)
      if (x.file_id !== null && (x.version_id === current.id || x.file_id === current.file_id))
        return { kind: 'concept', runId: run.run_id, outputId: x.output_id };
  return { kind: 'version', versionId: current.id };
}

/** A version a change in the chat made, the version it changed, and whether the design moved on. */
export interface ChatMade {
  versionId: string;
  baseId: string;
  moved: boolean;
}

/**
 * AI-08: the versions made by changes asked for in the chat ("Make it"), oldest first. The page
 * shows one by itself when the design did not move on, or when the picture it changed is still the
 * one on screen: `moved` is also set for a look that was picked but never made the current version.
 */
export function chatMadeVersions(p: Pick<WorkspaceProject, 'turns' | 'edits'>): ChatMade[] {
  const asked = new Set(p.turns.map((turn) => turn.action?.edit_id).filter(Boolean));
  return (p.edits ?? [])
    .filter((e) => asked.has(e.id) && e.status === 'done' && e.result_version_id !== null)
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map((e) => ({
      versionId: e.result_version_id!,
      baseId: e.base_version_id,
      moved: e.current_moved,
    }));
}

/** What the page does with a finished chat change, given the version on screen. */
export const showsChatMade = (made: ChatMade, onScreen: string | null): boolean =>
  !made.moved || made.baseId === onScreen;
