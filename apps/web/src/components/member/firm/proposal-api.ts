import {
  ProposalDesk,
  ProposalView,
  type ProposalAnswerBody,
  type ProposalMake,
} from '@tatva/contracts';
import { memberFetch, type MemberResult } from '@/lib/member-api';
import { costProblem } from './cost-api';

const enc = encodeURIComponent;

/** The firm's side: what the client would read, and making it a final version. */
export const proposalApi = (firmId: string, projectId: string) => {
  const at = `/firms/${enc(firmId)}/intelligence/projects/${enc(projectId)}/proposal`;
  return {
    read: () => memberFetch(at, ProposalDesk),
    make: (body: ProposalMake) => memberFetch(at, ProposalDesk, { method: 'POST', body }),
  };
};
export type ProposalApi = ReturnType<typeof proposalApi>;

/** The client's side: the address is the key, and there is no account. */
export const proposalLink = (token: string) => {
  const at = `/quote-links/${enc(token)}`;
  return {
    read: () => memberFetch(`${at}/proposal`, ProposalView),
    answer: (body: ProposalAnswerBody) =>
      memberFetch(`${at}/answer`, ProposalView, { method: 'POST', body }),
  };
};
export type ProposalLink = ReturnType<typeof proposalLink>;

type Failed = Extract<MemberResult<unknown>, { ok: false }>;

export function makeProblem(r: Failed): string {
  switch (r.details.reason) {
    case 'design_changed':
    case 'total_changed':
      return 'The design or a rate has changed since you opened this page. Read it again, then make the proposal.';
    case 'not_ready':
      return 'Something still stands in the way. It is listed under “Before you send”.';
    case 'already_made':
      return 'This is already the newest proposal.';
    case 'other_job':
      return 'This design already has proposals on another job.';
    case 'job_has_other_quote':
      return 'That job already has another quote, and this proposal cannot stand beside it.';
    case 'closed':
      return 'That job is closed. Choose one that is open.';
    default:
      return costProblem(r);
  }
}

export function answerProblem(r: Failed): string {
  switch (r.details.reason) {
    case 'expired':
      return 'The last day of this proposal has passed. Ask the firm for a new one.';
    case 'replaced':
      return 'There is a newer version. Ask the firm for its link.';
    case 'changed':
    case 'total_changed':
    case 'broken':
      return 'This is no longer what you read, so your answer was not saved. Load the page again.';
    case 'job_closed':
      return 'The firm has closed this job, so your answer was not saved. Speak to the firm.';
    case 'too_many_changes':
      return 'You have asked for as many changes here as Tatva can hold. Speak to the firm.';
    default:
      if (r.status === 404) return 'This link has ended. Ask the firm for a new one.';
      if (r.code === 'RATE_LIMITED') return 'Too many tries. Wait a minute, then try again.';
      if (r.code === 'VALIDATION_FAILED') return 'Check what you typed and try again.';
      return 'That did not go through. Try again.';
  }
}
