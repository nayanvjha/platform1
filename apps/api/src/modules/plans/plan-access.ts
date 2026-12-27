import { Logger } from '@nestjs/common';
import {
  firmRoleCan,
  type FirmRole,
  type PlanFinding,
  type PlanRole,
  type PlanStatusStep,
  type ProjectRole,
} from '@tatva/contracts';
import { sql } from 'drizzle-orm';
import { ApiError } from '../../common/errors/api-error';
import { enterFirm, enterFirmOf } from '../../common/firm-scope';
import type { Runner } from '../conversations/conversation-views';

/**
 * BF-140 running DS-059: the one permission check every plan route loads a plan through. It returns
 * the plan (with its current version) and the caller's role, or throws NOT_FOUND: a plan a person
 * cannot use is answered as missing, never as forbidden, so its existence is not revealed.
 *
 * Roles (D-DS row, REVIEW):
 * - owner: everything;
 * - editor: read every version, save new versions, restore as a new version, comment; never delete,
 *   rename, share, invite, export sheets or make alternatives;
 * - commenter: read every version and comment;
 * - viewer: read the current version and the version list.
 */
export type PlanNeed = 'read' | 'history' | 'comment' | 'write' | 'owner';

export const ROLE_CAN: Record<PlanRole, ReadonlySet<PlanNeed>> = {
  owner: new Set(['read', 'history', 'comment', 'write', 'owner']),
  editor: new Set(['read', 'history', 'comment', 'write']),
  commenter: new Set(['read', 'history', 'comment']),
  viewer: new Set(['read']),
};

export function roleCan(role: PlanRole, need: PlanNeed): boolean {
  return ROLE_CAN[role].has(need);
}

export interface PlanHead {
  id: string;
  title: string;
  /** Null on a firm's plan. */
  owner_user_id: string | null;
  /** The firm whose outside job this plan belongs to. */
  firm_id: string | null;
  project_id: string | null;
  project_archived: boolean | null;
  current_version: number;
  updated_at: string | Date;
  scene: unknown;
  findings: PlanFinding[] | null;
  errors: number | null;
  warnings: number | null;
  status: PlanStatusStep | null;
}

export interface PlanAccess {
  plan: PlanHead;
  role: PlanRole;
}

/**
 * W0.03: a project role read as a plan role. The project's professional and editors save versions
 * (plan `editor`); commenters and viewers keep their plan meaning. The project owner who is not the
 * plan's owner (none should exist: a project's plans are its owner's) is an editor, never the owner.
 */
const FROM_PROJECT: Record<ProjectRole, PlanRole> = {
  owner: 'editor',
  professional: 'editor',
  editor: 'editor',
  commenter: 'commenter',
  viewer: 'viewer',
};
/**
 * A firm's plan. Whoever may draw for the firm saves versions; every other active member
 * reads. Nobody is its `owner`, so what only an owner may do (delete, share, invite, send, issue)
 * answers 404 on a firm's plan.
 */
const fromFirm = (role: FirmRole): PlanRole =>
  firmRoleCan(role, 'plan.write') ? 'editor' : 'viewer';
const PLAN_RANK: Record<PlanRole, number> = { owner: 4, editor: 3, commenter: 2, viewer: 1 };
const log = new Logger('PlanAccess');

/**
 * W0.03: the people who may open plan `p` (a SQL alias with `owner_user_id`, `id` and `project_id`)
 * besides its owner: an active member of the plan's live home project (or its owner), or, during the
 * migration, an active `plan_members` row. For the reads that pick plans outside `planAccess`.
 * A firm's plan is never one of them: it stays out of personal canvases and libraries.
 */
export const planReachable = (p: string, userId: string) => sql`
  (${sql.raw(p)}.owner_user_id = ${userId}
   OR EXISTS (SELECT 1 FROM home_projects hp
               WHERE hp.id = ${sql.raw(p)}.project_id AND hp.deleted_at IS NULL
                 AND (hp.owner_user_id = ${userId}
                      OR EXISTS (SELECT 1 FROM project_members pm
                                  WHERE pm.project_id = hp.id AND pm.user_id = ${userId}
                                    AND pm.status = 'active')))
   OR EXISTS (SELECT 1 FROM plan_members m
               WHERE m.plan_id = ${sql.raw(p)}.id AND m.user_id = ${userId} AND m.status = 'active'))`;

/**
 * Loads plan `planId` for `userId` if their role meets `need`. `lock` takes `FOR UPDATE` on the plan
 * row (saves, restores and member or link counts). A deleted plan, a plan with no version, a plan the
 * person is not on, and a role below `need` are all NOT_FOUND.
 *
 * W0.03: the role comes from the plan's home project first (`project_members`, through the same
 * table as `projectAccess`), so one project membership opens every plan in it. `plan_members` is read
 * as a fallback during the migration: it never grants more than it granted before, and each time it
 * decides the role a log line says so, so the fallback can be removed once unused. Removing a
 * project member takes their access away at once (no cache).
 */
export async function planAccess(
  runner: Runner,
  userId: string,
  planId: string,
  need: PlanNeed,
  lock = false,
): Promise<PlanAccess> {
  const read = async () =>
    (await runner.execute(sql`
    SELECT p.id, p.title, p.owner_user_id, p.firm_id, p.current_version, p.updated_at, p.project_id,
           (hp.archived_at IS NOT NULL OR fj.status IN ('closed', 'cancelled')) AS project_archived,
           v.scene, v.findings, v.errors, v.warnings, v.status,
           m.role AS plan_role, fm.role AS firm_role,
           CASE WHEN hp.id IS NULL THEN NULL
                WHEN hp.owner_user_id = ${userId} THEN 'owner'
                ELSE pm.role END AS project_role
      FROM home_plans p
      LEFT JOIN home_projects hp ON hp.id = p.project_id AND hp.deleted_at IS NULL
      LEFT JOIN projects fj ON fj.id = p.firm_job_id
      LEFT JOIN firm_members fm
        ON fm.firm_id = p.firm_id AND fm.user_id = ${userId} AND fm.status = 'active'
      LEFT JOIN home_plan_versions v ON v.plan_id = p.id AND v.version = p.current_version
      LEFT JOIN plan_members m ON m.plan_id = p.id AND m.user_id = ${userId} AND m.status = 'active'
      LEFT JOIN project_members pm
        ON pm.project_id = hp.id AND pm.user_id = ${userId} AND pm.status = 'active'
     WHERE p.id = ${planId} AND p.deleted_at IS NULL
       AND (p.owner_user_id = ${userId} OR m.id IS NOT NULL OR pm.id IS NOT NULL
            OR hp.owner_user_id = ${userId} OR fm.id IS NOT NULL)
     ${lock ? sql`FOR UPDATE OF p` : sql``}`)) as unknown as (PlanHead & {
      plan_role: PlanRole | null;
      project_role: ProjectRole | null;
      firm_role: FirmRole | null;
    })[];
  let row = (await read())[0];
  // A firm's plan is hidden until the request says it works for that firm.
  if (!row && (await enterFirmOf(runner, userId, 'plan', planId))) row = (await read())[0];
  else if (row?.firm_id) await enterFirm(runner, userId, row.firm_id);
  if (!row || row.current_version < 1) throw new ApiError('NOT_FOUND');
  const { plan_role: planRole, project_role: projectRole, firm_role: firmRole, ...plan } = row;
  let role: PlanRole;
  if (plan.owner_user_id === userId) role = 'owner';
  // A firm's plan is opened by the firm's own roles only.
  else if (plan.firm_id) {
    if (!firmRole) throw new ApiError('NOT_FOUND');
    role = fromFirm(firmRole);
  } else {
    const fromProject = projectRole ? FROM_PROJECT[projectRole] : null;
    if (fromProject && (!planRole || PLAN_RANK[fromProject] >= PLAN_RANK[planRole]))
      role = fromProject;
    else {
      role = planRole!;
      log.log(`plan_members fallback decided the role on plan ${planId}`);
    }
  }
  if (!roleCan(role, need)) throw new ApiError('NOT_FOUND');
  return { plan, role };
}

/**
 * Whether the person may save to at least one live plan (its owner, or an editor through the plan or
 * its project): the people whose site photos (screens 108 and 110) have a plan to join. Which plan
 * a photo joins is still checked by `planAccess` when it is added.
 */
export async function writesAnyPlan(runner: Runner, userId: string): Promise<boolean> {
  const [row] = (await runner.execute(sql`
    SELECT EXISTS (SELECT 1 FROM home_plans p
                    WHERE p.owner_user_id = ${userId} AND p.deleted_at IS NULL)
        OR EXISTS (SELECT 1 FROM plan_members m
                     JOIN home_plans p ON p.id = m.plan_id AND p.deleted_at IS NULL
                    WHERE m.user_id = ${userId} AND m.status = 'active' AND m.role = 'editor')
        OR EXISTS (SELECT 1 FROM project_members pm
                     JOIN home_projects hp ON hp.id = pm.project_id AND hp.deleted_at IS NULL
                     JOIN home_plans p ON p.project_id = hp.id AND p.deleted_at IS NULL
                    WHERE pm.user_id = ${userId} AND pm.status = 'active'
                      AND pm.role IN ('editor', 'professional')) AS ok`)) as unknown as {
    ok: boolean;
  }[];
  return row?.ok === true;
}

/**
 * Every route of the plans controllers and the need it checks (DS-059 item 2). `none` routes read no
 * stored plan; `token` is the link holder's read (its own one-answer check in `PlanSharesService`);
 * `participant` is a conversation participant's read (DS-061, `PlanSendService`); `invitee` and
 * `member` are the invitee's own invitation and a member leaving. A unit test fails when a route is
 * added without a row here.
 */
export const PLAN_ROUTE_NEEDS: Record<
  string,
  PlanNeed | 'none' | 'token' | 'participant' | 'invitee' | 'owner_or_self'
> = {
  'GET /plans/:id/cabinets': 'read',
  'PUT /plans/:id/cabinets': 'write',
  'POST /plans/:id/cabinets/fill': 'read',
  'GET /plans/:id/cabinets/cut-list.csv': 'read',
  'GET /plans/:id/cabinets/hardware.csv': 'read',
  'POST /plans/:id/exports/cabinet-schedule': 'write',
  // W3.05: wall panels (PUT loads with read and refuses a viewer).
  'GET /plans/:id/panels': 'read',
  'PUT /plans/:id/panels': 'write',
  'GET /plans/:id/panels/:panelId/profile.dxf': 'read',
  // AHS-P02.5: furniture part model (apply loads with read and refuses a viewer).
  'GET /plans/:id/parts': 'read',
  'POST /plans/:id/parts/apply': 'write',
  // AHS-P02.8: the part checks of one version (any reader, nothing written).
  'POST /plans/:id/parts/checks': 'read',
  // AHS-P02.6: approve and reject a stored Tatva AI part proposal (load with read, refuse a viewer).
  'POST /plans/:id/parts/proposals/:pid/approve': 'write',
  'POST /plans/:id/parts/proposals/:pid/reject': 'write',
  // AHS-P02.4: geometry previews. Reads with read (an older version needs history); starting a
  // build loads with read and refuses a viewer (403) unless this piece's own preview already
  // answers it; cancelling loads with read and refuses a viewer (403).
  'POST /plans/:id/geometry-jobs': 'write',
  'GET /plans/:id/geometry-jobs': 'read',
  'GET /plans/:id/geometry-jobs/:jid': 'read',
  'DELETE /plans/:id/geometry-jobs/:jid': 'write',
  'GET /plans/:id/parts/:objectId/preview.glb': 'read',
  // AHS-P02.7: Tatva AI part proposals (load with read, refuse a viewer with 403; the read is
  // the caller's own run only).
  'POST /plans/:id/parts/proposals': 'write',
  'GET /plans/:id/parts/proposals': 'read',
  'GET /plans/:id/parts/proposals/:pid': 'read',
  // AHS-P07.1: a Tatva AI visual idea from a 3D view (loads with read, refuses a viewer with 403).
  'POST /plans/:id/pictures': 'write',
  // AHS-P07.3: the caller's own pictures of the plan, with drift and staleness computed on read.
  'GET /plans/:id/pictures': 'read',
  'GET /plans/:id/exports/glb': 'read',
  // W2.10: per kind. Sheets and snapshot rows stay owner only (404 to anyone else); an a3_set is
  // read by any reader of the plan and removed by a writer.
  'GET /plans/:id/exports/:exportId': 'read',
  'DELETE /plans/:id/exports/:exportId': 'read',
  'PUT /plans/:id': 'write',
  'DELETE /plans/:id': 'owner',
  'GET /plans/:id/shares': 'owner',
  'POST /plans/:id/shares': 'owner',
  'DELETE /plans/:id/shares/:shareId': 'owner',
  'POST /plans/:id/members': 'owner',
  'PATCH /plans/:id/members/:memberId': 'owner',
  'DELETE /plans/:id/members/:memberId': 'owner_or_self',
  'POST /plans/:id/send': 'owner',
  'GET /plans/:id/threads': 'comment',
  'POST /plans/:id/threads': 'comment',
  'POST /plans/:id/threads/read': 'comment',
  'POST /plans/:id/threads/:threadId/comments': 'comment',
  'POST /plans/:id/threads/:threadId/resolve': 'comment',
  'POST /plans/:id/threads/:threadId/reopen': 'comment',
  'PATCH /plans/:id/comments/:commentId': 'comment',
  'DELETE /plans/:id/comments/:commentId': 'comment',
};
