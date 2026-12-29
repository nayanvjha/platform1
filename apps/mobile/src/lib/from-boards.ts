import {
  type HomeProjectFromBoards,
  HomeProjectFromBoardsResult,
  ProjectSavedNotes,
  type SpineProject,
} from '@tatva/contracts';
import { api } from './api';
import { spineApi } from './project-spine';

/**
 * UX-06: the Saved space's reads and its one write. `POST /home-projects/from-boards` links the
 * member's own boards to a new project or to one they can edit; nothing is copied.
 */
export const makeProjectFromBoards = (body: HomeProjectFromBoards, idempotencyKey: string) =>
  api.request('/home-projects/from-boards', {
    method: 'POST',
    body,
    idempotencyKey,
    schema: HomeProjectFromBoardsResult,
    screenId: 'B-01',
  });

/** FR-7: the member's own notes on the saves linked to a project. */
export const readSavedNotes = (projectId: string) =>
  api.request(`/home-projects/${encodeURIComponent(projectId)}/saved-notes`, {
    schema: ProjectSavedNotes,
    screenId: 'HP-02',
  });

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

/** Which project each saved board is in, from the library (one read per page, not per project). */
export async function loadSavedLinks(): Promise<SavedLinks> {
  const projects = (await spineApi.projects()).data.filter((p) => !p.invite_id);
  const editable = projects.filter(
    (p) => (p.role === 'owner' && p.name !== LOOSE) || p.role === 'editor',
  );
  const byBoard = new Map<string, BoardLink[]>();
  if (projects.length === 0) return { editable, byBoard };
  const byId = new Map(projects.map((p) => [p.id, p]));
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const list: Awaited<ReturnType<typeof spineApi.library>> = await spineApi.library(
      `kind=board&limit=60${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
    );
    for (const a of list.data) {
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
    cursor = list.next_cursor;
    if (!cursor) break;
  }
  return { editable, byBoard };
}
