import {
  HomeProjectFromBoardsResult,
  ProjectAssetList,
  SpineProjectList,
  type HomeProjectFromBoards,
  type SpineProject,
} from '@tatva/contracts';
import { memberFetch } from './member-api';

/**
 * UX-06 on the web: the Saved space's reads and its one write, the same as the phone's
 * (`apps/mobile/src/lib/from-boards.ts`). `POST /home-projects/from-boards` links the member's own
 * boards to a new project or to one they can edit; nothing is copied.
 */
export const makeProjectFromBoards = (body: HomeProjectFromBoards, idempotencyKey: string) =>
  memberFetch('/home-projects/from-boards', HomeProjectFromBoardsResult, {
    method: 'POST',
    body,
    headers: { 'Idempotency-Key': idempotencyKey },
  });

/** Takes a board out of a project. The board itself stays in Saved. */
export const unlinkBoard = (projectId: string, assetId: string) =>
  memberFetch(
    `/home-projects/${encodeURIComponent(projectId)}/assets/${encodeURIComponent(assetId)}`,
    null,
    { method: 'DELETE' },
  );

/** One project a board is in. `canUnlink`: the member may change that project (owner or editor). */
export interface BoardLink {
  projectId: string;
  projectName: string;
  assetId: string;
  canUnlink: boolean;
}

export interface SavedLinks {
  /** Projects the member can put a board into. */
  editable: SpineProject[];
  /** Board id to the projects it is in. */
  byBoard: ReadonlyMap<string, BoardLink[]>;
}

/**
 * The project the server keeps for saves nobody has sorted: every hour it files each loose board there.
 * That is not a project the member chose, so such a board still counts as loose, and the step to a
 * project stays on offer. A board they put there themselves, or a renamed project, counts as usual.
 */
const LOOSE = 'My designs';

/** 60 a page, so this covers 600 linked boards; past that a chip may be missing, never wrong. */
const MAX_PAGES = 10;

/** Which project each saved board is in, or null when it cannot be read. */
export async function loadSavedLinks(): Promise<SavedLinks | null> {
  const mine = await memberFetch('/me/projects', SpineProjectList);
  if (!mine.ok) return null;
  const projects = mine.data.data.filter((p) => !p.invite_id);
  const editable = projects.filter(
    (p) => (p.role === 'owner' && p.name !== LOOSE) || p.role === 'editor',
  );
  const byBoard = new Map<string, BoardLink[]>();
  if (projects.length === 0) return { editable, byBoard };
  const byId = new Map(projects.map((p) => [p.id, p]));
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const list: Awaited<ReturnType<typeof readBoards>> = await readBoards(cursor);
    if (!list.ok) return null;
    for (const a of list.data.data) {
      const project = byId.get(a.project_id);
      if (!project || !a.ref_id) continue;
      if (project.name === LOOSE && a.provenance.linked_by === 'backfill') continue;
      const links = byBoard.get(a.ref_id) ?? [];
      links.push({
        projectId: project.id,
        projectName: project.name,
        assetId: a.id,
        canUnlink: project.role === 'owner' || project.role === 'editor',
      });
      byBoard.set(a.ref_id, links);
    }
    cursor = list.data.next_cursor;
    if (!cursor) break;
  }
  return { editable, byBoard };
}

const readBoards = (cursor: string | null) =>
  memberFetch(
    `/me/library?kind=board&limit=60${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    ProjectAssetList,
  );
