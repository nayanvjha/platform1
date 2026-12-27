import { firmRoleCan, type FirmNeed, type FirmRole } from '@tatva/contracts';
import { sql } from 'drizzle-orm';
import { ApiError } from '../../common/errors/api-error';
import { enterFirm } from '../../common/firm-scope';
import type { Runner } from '../conversations/conversation-views';

/**
 * The one permission check every firm route and every outside job is loaded through. The
 * role is read from `firm_members` each time, so a person who left or was removed is out at once.
 * To anyone who is not active staff, and for any id of another firm, the answer is NOT_FOUND. Staff
 * whose role does not allow it read FORBIDDEN.
 */
export interface FirmAccess {
  firm_id: string;
  name: string;
  professional_id: string | null;
  role: FirmRole;
  member_id: string;
}

function allow(role: FirmRole, need: FirmNeed): void {
  if (!firmRoleCan(role, need)) throw new ApiError('FORBIDDEN');
}

export async function firmAccess(
  runner: Runner,
  userId: string,
  firmId: string,
  need: FirmNeed,
  /** Locks the firm row, so two staff changes at once cannot take the last owner away. */
  lock = false,
): Promise<FirmAccess> {
  await enterFirm(runner, userId, firmId);
  const [row] = (await runner.execute(sql`
    SELECT f.id AS firm_id, f.business_name AS name, f.professional_id, m.role, m.id AS member_id
      FROM firms f
      JOIN firm_members m ON m.firm_id = f.id AND m.user_id = ${userId} AND m.status = 'active'
     WHERE f.id = ${firmId} ${lock ? sql`FOR UPDATE OF f` : sql``}`)) as unknown as FirmAccess[];
  if (!row) throw new ApiError('NOT_FOUND');
  allow(row.role, need);
  return row;
}

/** An outside job, named by its firm and its id together. A marketplace job is never one. */
export interface FirmJobRef {
  firm_id: string;
  id: string;
}

export interface FirmJobRow extends FirmAccess {
  id: string;
  title: string;
  status: 'proposed' | 'active' | 'handover' | 'closed' | 'cancelled';
  client_id: string;
  client_name: string;
  accepted_estimate_version: number | null;
}

export async function firmJobAccess(
  runner: Runner,
  userId: string,
  ref: FirmJobRef,
  need: FirmNeed,
  lock = false,
): Promise<FirmJobRow> {
  await enterFirm(runner, userId, ref.firm_id);
  const [row] = (await runner.execute(sql`
    SELECT p.id, p.title, p.status::text AS status, p.accepted_estimate_version,
           c.id AS client_id, c.name AS client_name, f.id AS firm_id, f.business_name AS name,
           f.professional_id, m.role, m.id AS member_id
      FROM projects p
      JOIN firms f ON f.id = p.firm_id
      JOIN firm_clients c ON c.id = p.firm_client_id AND c.firm_id = f.id
      JOIN firm_members m ON m.firm_id = f.id AND m.user_id = ${userId} AND m.status = 'active'
     WHERE p.id = ${ref.id} AND p.firm_id = ${ref.firm_id} AND p.kind = 'external'
     ${lock ? sql`FOR UPDATE OF p` : sql``}`)) as unknown as FirmJobRow[];
  if (!row) throw new ApiError('NOT_FOUND');
  allow(row.role, need);
  return row;
}

/** A job that is done or dropped is read only. */
export function assertJobOpen(job: Pick<FirmJobRow, 'status'>): void {
  if (job.status !== 'proposed' && job.status !== 'active')
    throw new ApiError('PROJECT_STATE', { reason: job.status });
}

/**
 * Every route of the firms controller and what it needs. `signed_in` routes read only the caller's
 * own firms and invitations; `self_or_staff` is a person leaving, or staff being taken out. A unit
 * test fails when a route is added without a row here, or a row names no route.
 */
export const FIRM_ROUTE_NEEDS: Record<string, FirmNeed | 'signed_in' | 'self_or_staff'> = {
  'GET /firms': 'signed_in',
  'POST /firms': 'signed_in',
  'POST /firm-invites/:memberId/accept': 'signed_in',
  'POST /firm-invites/:memberId/decline': 'signed_in',
  'GET /firms/:firmId': 'firm.read',
  'PUT /firms/:firmId/details': 'firm.edit',
  'GET /firms/:firmId/rate-library': 'price.write',
  'POST /firms/:firmId/rate-books/check': 'price.write',
  'GET /firms/:firmId/rate-books': 'price.write',
  'POST /firms/:firmId/rate-books': 'price.write',
  'GET /firms/:firmId/rate-books/:version': 'price.write',
  'GET /firms/:firmId/rate-books/:version/export': 'price.write',
  'POST /firms/:firmId/rate-books/:version/withdraw': 'price.write',
  'GET /firms/:firmId/intelligence/projects': 'price.read',
  'GET /firms/:firmId/intelligence/projects/:projectId': 'price.read',
  'PUT /firms/:firmId/intelligence/projects/:projectId': 'price.write',
  'DELETE /firms/:firmId/intelligence/projects/:projectId': 'price.write',
  'GET /firms/:firmId/intelligence/projects/:projectId/cost': 'price.read',
  'GET /firms/:firmId/intelligence/projects/:projectId/cost/change': 'price.read',
  'PUT /firms/:firmId/intelligence/projects/:projectId/cost/rate': 'price.write',
  'POST /firms/:firmId/intelligence/projects/:projectId/cost/try': 'price.read',
  'POST /firms/:firmId/intelligence/projects/:projectId/cost/swap': 'price.write',
  'GET /firms/:firmId/intelligence/projects/:projectId/proposal': 'price.read',
  'POST /firms/:firmId/intelligence/projects/:projectId/proposal': 'price.write',
  // What is listed depends on the role: a person is shown only what they may act on.
  'GET /firms/:firmId/intelligence/today': 'firm.read',
  'GET /firms/:firmId/intelligence/rates': 'price.read',
  'PUT /firms/:firmId/intelligence/rates': 'price.write',
  'GET /firms/:firmId/privacy': 'firm.data',
  'PUT /firms/:firmId/privacy/:purpose': 'firm.data',
  'GET /firms/:firmId/access-history': 'firm.data',
  'POST /firms/:firmId/data-exports': 'firm.data',
  'GET /firms/:firmId/data-exports/:exportId': 'firm.data',
  'GET /firms/:firmId/deletion': 'firm.data',
  'POST /firms/:firmId/deletion': 'firm.data',
  'DELETE /firms/:firmId/deletion': 'firm.data',
  'GET /firm-deletions/:deletionId': 'signed_in',
  'GET /firms/:firmId/jobs/:jobId/estimates/:version/client-copy': 'price.read',
  'POST /firms/:firmId/jobs/:jobId/estimates/:version/client-copy': 'price.read',
  'POST /firms/:firmId/jobs/:jobId/estimates/:version/internal-copy': 'price.write',
  // An internal file needs `price.write`; the service asks once it knows which file it is.
  'GET /firms/:firmId/jobs/:jobId/estimates/:version/files/:exportId': 'price.read',
  'PUT /firms/:firmId/jobs/:jobId/estimates/draft/scope': 'price.write',
  'GET /firms/:firmId/jobs/:jobId/timings': 'job.read',
  'POST /firms/:firmId/jobs/:jobId/timings': 'job.write',
  // Saying that the times are right needs `approval.record`; the service asks when it reads the tap.
  'POST /firms/:firmId/jobs/:jobId/timings/:timingId/taps': 'job.write',
  'GET /firms/:firmId/jobs/:jobId/site': 'job.read',
  'PUT /firms/:firmId/jobs/:jobId/site/stages/:stage': 'job.write',
  'POST /firms/:firmId/jobs/:jobId/site/questions': 'job.write',
  'PUT /firms/:firmId/jobs/:jobId/site/questions/:questionId': 'job.write',
  'POST /firms/:firmId/jobs/:jobId/site/photos': 'job.write',
  'GET /firms/:firmId/timing-export': 'firm.data',
  'GET /firms/:firmId/jobs/:jobId/estimates/:version/checks': 'price.read',
  'POST /firms/:firmId/jobs/:jobId/estimates/:version/checks': 'approval.record',
  'GET /firms/:firmId/jobs/:jobId/actuals': 'price.write',
  'POST /firms/:firmId/jobs/:jobId/actuals': 'price.write',
  'GET /firms/:firmId/members': 'firm.read',
  'POST /firms/:firmId/members': 'staff.manage',
  'PATCH /firms/:firmId/members/:memberId': 'staff.manage',
  'DELETE /firms/:firmId/members/:memberId': 'self_or_staff',
  'GET /firms/:firmId/clients': 'job.read',
  'POST /firms/:firmId/clients': 'client.write',
  'PUT /firms/:firmId/clients/:clientId': 'client.write',
  'DELETE /firms/:firmId/clients/:clientId': 'client.write',
  'GET /firms/:firmId/jobs': 'job.read',
  'POST /firms/:firmId/jobs': 'job.write',
  'GET /firms/:firmId/jobs/:jobId': 'job.read',
  'PATCH /firms/:firmId/jobs/:jobId': 'job.write',
  'POST /firms/:firmId/jobs/:jobId/close': 'job.write',
  'POST /firms/:firmId/jobs/:jobId/plans': 'plan.write',
  'GET /firms/:firmId/jobs/:jobId/estimates/draft/priced': 'price.write',
  'PUT /firms/:firmId/jobs/:jobId/estimates/draft/priced': 'price.write',
  'POST /firms/:firmId/jobs/:jobId/estimates/draft/add-library-items': 'price.write',
  'PUT /firms/:firmId/jobs/:jobId/estimates/draft/fee-options': 'price.write',
  'POST /firms/:firmId/jobs/:jobId/estimates/draft/fill-from-plan': 'price.write',
  'POST /firms/:firmId/jobs/:jobId/estimates/draft/reprice': 'price.write',
  'POST /firms/:firmId/jobs/:jobId/estimates/draft/finalise': 'price.write',
  'GET /firms/:firmId/jobs/:jobId/estimates/:version/rates': 'price.read',
  'GET /firms/:firmId/jobs/:jobId/estimates/:version/document': 'price.read',
  'POST /firms/:firmId/jobs/:jobId/estimates/:version/exports': 'price.read',
  'GET /firms/:firmId/jobs/:jobId/estimates/:version/exports/:exportId': 'price.read',
  'POST /firms/:firmId/jobs/:jobId/estimates/:version/shares': 'price.write',
  'GET /firms/:firmId/jobs/:jobId/estimates/:version/shares': 'price.write',
  'DELETE /firms/:firmId/jobs/:jobId/estimates/:version/shares/:shareId': 'price.write',
  'POST /firms/:firmId/jobs/:jobId/estimates/:version/approval': 'approval.record',
};

/** What a page of the firm calls a job: its title and its client. The caller has checked the firm. */
export async function firmJobLabel(
  run: Runner,
  jobId: string,
): Promise<{ id: string; title: string; client: string }> {
  const rows = (await run.execute(sql`
    SELECT p.id, p.title, c.name AS client
      FROM projects p JOIN firm_clients c ON c.id = p.firm_client_id
     WHERE p.id = ${jobId}`)) as unknown as { id: string; title: string; client: string }[];
  if (!rows[0]) throw new ApiError('NOT_FOUND');
  return rows[0];
}

/**
 * Which versions of a job a version stands among. A room of a job has its own proposals, so an answer
 * to one room never touches another. A quote written by hand is for the whole job.
 */
export const sameRoom = (jobId: string, version: number) => sql`(
  NOT EXISTS (SELECT 1 FROM firm_proposals a WHERE a.project_id = ${jobId} AND a.version = ${version})
  OR version IN (SELECT b.version FROM firm_proposals a
                   JOIN firm_proposals b ON b.project_id = a.project_id AND b.design_id = a.design_id
                  WHERE a.project_id = ${jobId} AND a.version = ${version}))`;
