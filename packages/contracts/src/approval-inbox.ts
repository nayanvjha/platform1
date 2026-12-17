import { ApprovalScope, ApprovalSubjectKind, ApproverRole } from './approvals';
import {
  MILESTONE_TITLE_MAX,
  PROJECT_NAME_MAX,
  PROJECT_TITLE_MAX,
  ProjectSide,
} from './project-record';
import { z } from './zod';

const isoInstant = z.iso.datetime({ offset: false });
const id = z.uuid();

/** Most rows in each live list of the inbox, and in its history. */
export const APPROVAL_INBOX_MAX = 100;
export const APPROVAL_INBOX_HISTORY_MAX = 50;
/** The longest place or subject name the history carries (a plan, design or home project name). */
export const APPROVAL_INBOX_NAME_MAX = 200;

/**
 * Design parity P2.17 (screen 073): one decision still open on a job the viewer holds a seat on.
 * `estimate`: the newest sent version, not yet answered (`change` when the job already has an
 * accepted version). `milestone`: a milestone the professional submitted, not yet confirmed.
 * `handover`: the professional asked for handover and checked every line; sent only to a client that
 * lists `handover_waits` in `x-tatva-client-features`. The decision itself is made on the job's own screen (accept needs the version and total the homeowner
 * saw, D-PR1-12), so a row only says what waits and where to open it.
 */
export const ApprovalInboxItem = z
  .object({
    kind: z.enum(['estimate', 'milestone', 'handover']),
    job_id: id,
    job_title: z.string().max(PROJECT_TITLE_MAX),
    /** The other side's name as the viewer sees it. */
    counterpart_name: z.string().max(PROJECT_NAME_MAX),
    /** The estimate version (for a milestone, the one it was agreed in; for a handover, the agreed one). */
    version: z.number().int().min(1),
    /** An estimate that changes an already accepted one. */
    change: z.boolean(),
    /** The estimate total as the professional sent it (estimate rows only). */
    total_paise: z.number().int().min(0).nullable(),
    milestone_id: id.nullable(),
    milestone_title: z.string().max(MILESTONE_TITLE_MAX).nullable(),
    /** When it was sent (estimate), submitted (milestone) or asked for (handover). */
    at: isoInstant,
  })
  .strict();
export type ApprovalInboxItem = z.infer<typeof ApprovalInboxItem>;

/** One decision from the approvals record (W0.04), on a project or a job the viewer can see. */
export const ApprovalInboxHistoryItem = z
  .object({
    id,
    subject_kind: ApprovalSubjectKind,
    subject_id: id,
    subject_version: z.number().int().min(0),
    scope: ApprovalScope,
    /** Superseded rows are bookkeeping and are left out. */
    decision: z.enum(['approved', 'rejected', 'withdrawn']),
    approver_name: z.string().max(120),
    approver_role: ApproverRole,
    decided_at: isoInstant,
    /** The decided thing's own name where it has one (a milestone, plan or design). */
    title: z.string().max(APPROVAL_INBOX_NAME_MAX).nullable(),
    /** The job's title, else the home project's name. */
    place: z.string().max(APPROVAL_INBOX_NAME_MAX).nullable(),
    /** Set only when the viewer holds the job's seat in their active role (the record opens). */
    job_id: id.nullable(),
    milestone_id: id.nullable(),
  })
  .strict();
export type ApprovalInboxHistoryItem = z.infer<typeof ApprovalInboxHistoryItem>;

/**
 * `GET /me/approvals`: what waits for the viewer across all their jobs and projects, read from the
 * existing sources (no approvals table of its own). Sides follow the active role, as `GET /projects`
 * does. A list is null when its source's switch is off: `waiting` and `open` need
 * `features.project_record`; `history` needs `features.project_spine` (the approvals record), and
 * leaves out job decisions while `features.project_record` is off. Both off is 404 NOT_FOUND.
 */
export const ApprovalInbox = z
  .object({
    side: ProjectSide,
    /** Decisions that are the viewer's to make, newest first. */
    waiting: z.array(ApprovalInboxItem).max(APPROVAL_INBOX_MAX).nullable(),
    /** Decisions the viewer asked for that the other side has not made yet, newest first. */
    open: z.array(ApprovalInboxItem).max(APPROVAL_INBOX_MAX).nullable(),
    /** Recorded decisions, newest first. */
    history: z.array(ApprovalInboxHistoryItem).max(APPROVAL_INBOX_HISTORY_MAX).nullable(),
  })
  .strict();
export type ApprovalInbox = z.infer<typeof ApprovalInbox>;
