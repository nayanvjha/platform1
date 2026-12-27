import type { ProjectRole } from '@tatva/contracts';
import { sql } from 'drizzle-orm';
import { ApiError } from '../../common/errors/api-error';
import type { Runner } from '../conversations/conversation-views';

/**
 * G-10 task 6: the one permission check every project-scoped query goes through (13_BACKEND
 * section 3 proposes `modules/projects/`; it lives here, beside the new services, and the existing
 * home-project routes import it). A project the caller cannot use answers PROJECT_NOT_FOUND (404),
 * never 403, so its existence is not revealed (the `planAccess` pattern).
 *
 * Roles: owner everything; editor view, comment and edit assets; commenter view and comment;
 * viewer view. W0.03: professional view, comment, edit assets and `job` (add and tick project steps,
 * and the job records linked to the project). Only the owner manages members, renames, archives or
 * deletes. This is the one check for plans, canvases, briefs and jobs on a project (plan access
 * resolves a project role through `projectAccessRole` first).
 */
export type ProjectNeed = 'view' | 'comment' | 'edit' | 'job' | 'owner';

const CAN: Record<ProjectRole, ReadonlySet<ProjectNeed>> = {
  owner: new Set(['view', 'comment', 'edit', 'job', 'owner']),
  editor: new Set(['view', 'comment', 'edit']),
  commenter: new Set(['view', 'comment']),
  viewer: new Set(['view']),
  professional: new Set(['view', 'comment', 'edit', 'job']),
};

export function projectRoleCan(role: ProjectRole, need: ProjectNeed): boolean {
  return CAN[role].has(need);
}

export interface ProjectHead {
  id: string;
  name: string;
  owner_user_id: string;
  archived: boolean;
  role: ProjectRole;
}

/**
 * Loads project `projectId` for `userId` when their role meets `need`, or throws
 * PROJECT_NOT_FOUND (deleted project, deleted or missing account, not on it, role too low).
 * `lock` takes FOR UPDATE on the project row. `missing` swaps the error code (the older
 * home-project routes answer NOT_FOUND and keep doing so).
 */
export async function projectAccess(
  runner: Runner,
  userId: string,
  projectId: string,
  need: ProjectNeed,
  opts: { lock?: boolean; missing?: 'PROJECT_NOT_FOUND' | 'NOT_FOUND' } = {},
): Promise<ProjectHead> {
  const rows = (await runner.execute(sql`
    SELECT hp.id, hp.name, hp.owner_user_id, (hp.archived_at IS NOT NULL) AS archived,
           CASE WHEN hp.owner_user_id = ${userId} THEN 'owner' ELSE m.role END AS role
      FROM home_projects hp
      JOIN users u ON u.id = ${userId} AND u.deleted_at IS NULL
      LEFT JOIN project_members m
        ON m.project_id = hp.id AND m.user_id = ${userId} AND m.status = 'active'
     WHERE hp.id = ${projectId} AND hp.deleted_at IS NULL
       AND (hp.owner_user_id = ${userId} OR m.id IS NOT NULL)
     ${opts.lock ? sql`FOR UPDATE OF hp` : sql``}`)) as unknown as ProjectHead[];
  const row = rows[0];
  if (!row || !projectRoleCan(row.role, need))
    throw new ApiError(opts.missing ?? 'PROJECT_NOT_FOUND');
  return row;
}

/** SQL fragment: the project ids `userId` can view (owner or active member), live projects only. */
export const viewableProjects = (userId: string) => sql`
  SELECT hp.id FROM home_projects hp
   WHERE hp.deleted_at IS NULL
     AND (hp.owner_user_id = ${userId}
          OR EXISTS (SELECT 1 FROM project_members m
                      WHERE m.project_id = hp.id AND m.user_id = ${userId} AND m.status = 'active'))`;

/**
 * Every project route and the need it checks (G-10 task 6). A unit test fails when a project route
 * is added without a row here. `invitee` is the invitation's own person; `owner_or_self` lets a
 * member leave; `member` routes list only what the caller can view.
 */
export const PROJECT_ROUTE_NEEDS: Record<
  string,
  ProjectNeed | 'invitee' | 'owner_or_self' | 'member'
> = {
  'GET /home-projects/:id/assets': 'view',
  'POST /home-projects/:id/assets': 'edit',
  'PATCH /home-projects/:id/assets/:assetId': 'edit',
  'DELETE /home-projects/:id/assets/:assetId': 'edit',
  'GET /home-projects/:id/assets/:assetId/image': 'view',
  'GET /home-projects/:id/assets/:assetId/link': 'view',
  'POST /home-projects/:id/assets/:assetId/cover': 'edit',
  'GET /home-projects/:id/cover/image': 'view',
  'GET /home-projects/:id/members': 'view',
  // HZ-08: the shortlist and the facts-only compare (a member reads; edit rights write).
  'GET /home-projects/:id/shortlist': 'view',
  'GET /home-projects/:id/shortlist/compare': 'view',
  'GET /home-projects/:id/shortlist/faces': 'view',
  'PUT /home-projects/:id/shortlist/:professionalId': 'edit',
  'DELETE /home-projects/:id/shortlist/:professionalId': 'edit',
  // INT-02: Tatva AI choices, the household's own (the service turns the professional role away).
  'GET /home-projects/:id/ai-selections': 'view',
  'POST /home-projects/:id/ai-selections': 'edit',
  'PATCH /home-projects/:id/ai-selections/:selectionId': 'edit',
  'DELETE /home-projects/:id/ai-selections/:selectionId': 'edit',
  'POST /home-projects/:id/ai-selections/:selectionId/undo': 'edit',
  'GET /me/ai-selections/target': 'member',
  // UX-07: the rooms and the next step on each project card.
  'GET /me/project-cards': 'member',
  // W0.03: the jobs linked to the project, the one People list and the checklist (GET
  // /home-projects/:id, the brief, is `view` too; its writes stay `owner`).
  'GET /home-projects/:id/jobs': 'view',
  // W0.04: the Approvals history for members; the generic approval checks the owner or the
  // professional itself (any other member gets 404).
  'GET /home-projects/:id/approvals': 'view',
  'POST /home-projects/:id/approvals': 'view',
  // P2.3: the Project Brain, a read-only synthesis for every member (the brief's need).
  'GET /home-projects/:id/brain': 'view',
  // INT-01: the project context for a member's tools (`for=tatva_ai` needs the owner or an editor).
  'GET /home-projects/:id/context': 'view',
  // 026: what happened on the project, for every member.
  'GET /home-projects/:id/activity': 'view',
  // SMC-26: the counts behind the journey card, for every member.
  'GET /home-projects/:id/progress': 'view',
  'GET /home-projects/:id/people': 'view',
  // INT-07: the journey and the Brain panel, for every member; each reader gets their own share.
  'GET /home-projects/:id/journey': 'view',
  'POST /home-projects/:id/journey/stages/:key/skip': 'edit',
  'POST /home-projects/:id/journey/stages/:key/unskip': 'edit',
  'GET /home-projects/:id/brain-panel': 'view',
  'POST /home-projects/:id/brain-panel/resolve': 'owner',
  // UX-06: the caller's own notes on the boards linked to the project.
  'GET /home-projects/:id/saved-notes': 'view',
  // The next step, and the requirements with their confirmations: every member; the service
  // narrows who may confirm or remove.
  'GET /home-projects/:id/next-step': 'view',
  'POST /home-projects/:id/next-step/dismiss': 'view',
  'GET /home-projects/:id/requirements': 'view',
  'POST /home-projects/:id/requirements/confirmations': 'view',
  'DELETE /home-projects/:id/requirements/confirmations/:key': 'view',
  // The confirmed bedroom brief.
  'GET /home-projects/:id/room-brief': 'view',
  'PUT /home-projects/:id/room-brief': 'edit',
  // INT-04: the caller's own jobs in the project; the service answers 404 for any other person's.
  'GET /home-projects/:id/quotes/compare': 'owner',
  'POST /home-projects/:id/duplicate': 'owner',
  'POST /home-projects/:id/archive': 'owner',
  'POST /home-projects/:id/restore': 'owner',
  'GET /home-projects/:id/steps': 'view',
  'POST /home-projects/:id/steps': 'job',
  'PATCH /home-projects/:id/steps/:stepId': 'job',
  'DELETE /home-projects/:id/steps/:stepId': 'owner',
  'POST /home-projects/:id/members': 'owner',
  'PATCH /home-projects/:id/members/:memberId': 'owner',
  'DELETE /home-projects/:id/members/:memberId': 'owner_or_self',
  'POST /me/project-invites/:id/accept': 'invitee',
  'POST /me/project-invites/:id/decline': 'invitee',
  'GET /me/projects': 'member',
  // Design parity P2.17: the approvals inbox reads only what the caller can view or holds a seat on.
  'GET /me/approvals': 'member',
  'GET /me/library': 'member',
  'GET /me/library/search': 'member',
  'POST /collections/items/:id/save-to-project': 'edit',
};
