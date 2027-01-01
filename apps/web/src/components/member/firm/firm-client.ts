import {
  Firm,
  FirmClient,
  FirmClientList,
  FirmFilled,
  FirmJob,
  FirmJobList,
  FirmJobPlanMade,
  FirmList,
  FirmMember,
  FirmMemberList,
  FirmToday,
  HomeProjectDetail,
  HomeProjectList,
  RateLibrary,
  type FirmApprovalCreate,
  type FirmClientPut,
  type FirmDetails,
  type FirmJobClose,
  type FirmRole,
} from '@tatva/contracts';
import { memberFetch, type MemberResult } from '@/lib/member-api';
import { quoteJobApi } from '../quote-client';

const enc = encodeURIComponent;
const at = (firmId: string) => `/firms/${enc(firmId)}`;
const jobAt = (firmId: string, jobId: string) => `${at(firmId)}/jobs/${enc(jobId)}`;

/** The pages of a firm. */
export const FIRM_PATHS = {
  home: '/firm',
  firm: (id: string) => `/firm/${enc(id)}`,
  details: (id: string) => `/firm/${enc(id)}/details`,
  job: (id: string, jobId: string) => `/firm/${enc(id)}/jobs/${enc(jobId)}`,
  quote: (id: string, jobId: string) => `/firm/${enc(id)}/jobs/${enc(jobId)}/quote`,
  rates: (id: string) => `/firm/${enc(id)}/rates`,
  designs: (id: string) => `/firm/${enc(id)}/projects`,
  cost: (id: string, projectId: string) => `/firm/${enc(id)}/projects/${enc(projectId)}/cost`,
  proposal: (id: string, projectId: string) =>
    `/firm/${enc(id)}/projects/${enc(projectId)}/proposal`,
  privacy: (id: string) => `/firm/${enc(id)}/privacy`,
  deleted: (deletionId: string) => `/firm/deleted/${enc(deletionId)}`,
  rateBook: (id: string, v: number) => `/firm/${enc(id)}/rates/${v}`,
  newRoom: (id: string, jobId: string) => `/firm/${enc(id)}/jobs/${enc(jobId)}/rooms/new`,
  room: (id: string, jobId: string, roomId: string) =>
    `/firm/${enc(id)}/jobs/${enc(jobId)}/rooms/${enc(roomId)}`,
  version: (id: string, jobId: string, v: number) =>
    `/firm/${enc(id)}/jobs/${enc(jobId)}/quote/${v}`,
  time: (id: string, jobId: string) => `/firm/${enc(id)}/jobs/${enc(jobId)}/time`,
  costs: (id: string, jobId: string) => `/firm/${enc(id)}/jobs/${enc(jobId)}/costs`,
  files: (id: string, jobId: string, v: number) =>
    `/firm/${enc(id)}/jobs/${enc(jobId)}/quote/${v}/files`,
};

/** A firm, its staff, its private clients and its jobs for clients who are not on Tatva. */
export const firmClient = {
  list: () => memberFetch('/firms', FirmList),
  create: (business_name: string) =>
    memberFetch('/firms', Firm, { method: 'POST', body: { business_name } }),
  answer: (memberId: string, yes: boolean) =>
    memberFetch(`/firm-invites/${enc(memberId)}/${yes ? 'accept' : 'decline'}`, FirmList, {
      method: 'POST',
    }),
  get: (id: string) => memberFetch(at(id), Firm),
  /** 404 while `lab_firm_today` is off. */
  today: (id: string) => memberFetch(`${at(id)}/intelligence/today`, FirmToday),
  putDetails: (id: string, body: FirmDetails) =>
    memberFetch(`${at(id)}/details`, Firm, { method: 'PUT', body }),
  rates: (id: string) => memberFetch(`${at(id)}/rate-library`, RateLibrary),

  members: (id: string) => memberFetch(`${at(id)}/members`, FirmMemberList),
  invite: (id: string, phone: string, role: FirmRole) =>
    memberFetch(`${at(id)}/members`, FirmMember, { method: 'POST', body: { phone, role } }),
  setRole: (id: string, memberId: string, role: FirmRole) =>
    memberFetch(`${at(id)}/members/${enc(memberId)}`, FirmMember, {
      method: 'PATCH',
      body: { role },
    }),
  endMember: (id: string, memberId: string) =>
    memberFetch(`${at(id)}/members/${enc(memberId)}`, null, { method: 'DELETE' }),

  clients: (id: string) => memberFetch(`${at(id)}/clients`, FirmClientList),
  addClient: (id: string, body: FirmClientPut) =>
    memberFetch(`${at(id)}/clients`, FirmClient, { method: 'POST', body }),
  putClient: (id: string, clientId: string, body: FirmClientPut) =>
    memberFetch(`${at(id)}/clients/${enc(clientId)}`, FirmClient, { method: 'PUT', body }),
  removeClient: (id: string, clientId: string) =>
    memberFetch(`${at(id)}/clients/${enc(clientId)}`, null, { method: 'DELETE' }),

  jobs: (id: string) => memberFetch(`${at(id)}/jobs`, FirmJobList),
  createJob: (id: string, title: string, client_id: string) =>
    memberFetch(`${at(id)}/jobs`, FirmJob, { method: 'POST', body: { title, client_id } }),
  job: (id: string, jobId: string) => memberFetch(jobAt(id, jobId), FirmJob),
  closeJob: (id: string, jobId: string, outcome: FirmJobClose['outcome']) =>
    memberFetch(`${jobAt(id, jobId)}/close`, FirmJob, { method: 'POST', body: { outcome } }),
  copyPlan: (id: string, jobId: string, copy_plan_id: string) =>
    memberFetch(`${jobAt(id, jobId)}/plans`, FirmJobPlanMade, {
      method: 'POST',
      body: { copy_plan_id },
    }),
  fill: (id: string, jobId: string, plan_id: string) =>
    memberFetch(`${jobAt(id, jobId)}/estimates/draft/fill-from-plan`, FirmFilled, {
      method: 'POST',
      body: { plan_id },
    }),
  recordApproval: (id: string, jobId: string, version: number, body: FirmApprovalCreate) =>
    memberFetch(`${jobAt(id, jobId)}/estimates/${version}/approval`, FirmJob, {
      method: 'POST',
      body,
    }),
  quote: (id: string, jobId: string) => quoteJobApi(`${jobAt(id, jobId)}/estimates`, 'finalise'),
};

export interface OwnPlan {
  id: string;
  name: string;
}
/** The person's own plans, newest project first, to copy one into a job. */
export async function ownPlans(): Promise<OwnPlan[] | null> {
  const list = await memberFetch('/home-projects?limit=20', HomeProjectList);
  if (!list.ok) return null;
  const projects = await Promise.all(
    list.data.items
      .filter((p) => p.plan_count > 0)
      .map((p) => memberFetch(`/home-projects/${enc(p.id)}`, HomeProjectDetail)),
  );
  return projects.flatMap((p) =>
    p.ok ? p.data.plans.map((x) => ({ id: x.id, name: `${p.data.name}: ${x.title}` })) : [],
  );
}

/** What went wrong, in words a person can act on. */
export function firmProblem(r: Extract<MemberResult<unknown>, { ok: false }>): string {
  const why = r.details.reason;
  if (why === 'deletion_waiting') return 'The deletion of this firm is already asked for.';
  if (why === 'last_owner')
    return 'A firm always needs an owner. Make someone else an owner first.';
  if (why === 'too_many_firms') return 'You have already started as many firms as one person can.';
  if (why === 'other_plan')
    return 'This draft already follows another plan. Take its items out of the quote first.';
  if (why === 'total_changed')
    return 'The total has changed. Close this, read it again, then record.';
  if (why === 'not_checked')
    return 'A person of your firm has to check this quote before your client gets it.';
  if (why === 'not_allowed') return 'Your firm does not allow timing any more.';
  if (why === 'too_many_timings') return 'This job has as many timers as it can hold.';
  if (why === 'timing_finished') return 'This timer was already finished, maybe on another device.';
  if (why === 'timing_running' || why === 'timing_state')
    return 'This timer was changed in the meantime, maybe on another device.';
  if (why === 'no_approval') return 'Record that your client agreed to a quote first.';
  if (why === 'already_there')
    return 'Someone typed or corrected this cost in the meantime. Close this and read it again.';
  if (why === 'dropped') return 'This job was dropped, so no costs can be added.';
  if (why === 'expired') return 'That day is after the quote ran out. Make a new version first.';
  if (why === 'not_approved') return 'Record that your client agreed before you mark the job done.';
  if (why === 'check_again')
    return 'Something changed since you looked. Read the rows again, then save.';
  if (why === 'rates_ended') return 'The last day of your rates has passed. Load a new rate file.';
  if (why === 'no_rates') return 'There is no rate version in use. Load a rate file first.';
  if (why === 'plan_not_scaled')
    return 'This plan has no scale yet, so its sizes cannot go in a quote.';
  if (r.code === 'BLOCKED_TEXT') return 'Remove phone numbers and links from what you wrote.';
  if (r.code === 'PLAN_MEMBER_EXISTS') return 'That number is already in the firm or invited.';
  if (r.code === 'PLAN_INVITE_OWN_NUMBER') return 'That is your own number.';
  if (r.code === 'MEMBER_LIMIT_REACHED') return 'The firm has as many people as it can hold.';
  if (r.code === 'DESIGN_LIMIT_REACHED') return 'This job has as many plans as it can hold.';
  if (r.code === 'RATE_LIMITED') return 'Too many tries. Wait a little, then try again.';
  if (r.code === 'FORBIDDEN') return 'Your role in this firm does not allow that.';
  if (r.code === 'VALIDATION_FAILED') return 'Check what you typed and try again.';
  return 'That did not go through. Try again.';
}
