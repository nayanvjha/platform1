import { CreatePlan } from './plan';
import { Money, QuoteProfilePut } from './quotation-studio';
import { z } from './zod';

/**
 * A firm, its staff, its private clients and jobs for clients who do not use Tatva. Behind
 * `lab_firms` (404 while off). The firm owns the work; the person who made it is history only.
 * Nothing here ever reaches the client: no account, no message, no notice.
 */
const uuid = z.uuid();
const text = (max: number) => z.string().trim().max(max);
const named = (max: number) => z.string().trim().min(1).max(max);

export const FirmRole = z.enum(['owner', 'manager', 'estimator', 'designer', 'viewer']);
export type FirmRole = z.infer<typeof FirmRole>;

/** A Tatva staff member looks into one firm, read only. The reason goes in the header. */
export const FirmSupportOpen = z.object({ minutes: z.number().int().min(5).max(60) }).strict();
export type FirmSupportOpen = z.infer<typeof FirmSupportOpen>;

export const FirmSupportAccess = z
  .object({ id: uuid, firm_id: uuid, expires_at: z.iso.datetime({ offset: true }) })
  .strict();
export type FirmSupportAccess = z.infer<typeof FirmSupportAccess>;

/** What support sees: never a client, a rate or an AI project. */
export const FirmSupportView = z
  .object({
    firm: z.object({ id: uuid, name: z.string() }).strict(),
    expires_at: z.iso.datetime({ offset: true }),
    staff: z.array(
      z.object({ role: FirmRole, status: z.string(), people: z.number().int() }).strict(),
    ),
    jobs: z.array(
      z
        .object({
          id: uuid,
          title: z.string(),
          status: z.string(),
          plans: z.number().int(),
          quotes: z.number().int(),
        })
        .strict(),
    ),
  })
  .strict();
export type FirmSupportView = z.infer<typeof FirmSupportView>;

/** What a firm's route needs. Every firm route names one; `FIRM_ROLE_CAN` is the only answer. */
export const FirmNeed = z.enum([
  'firm.read',
  'firm.edit',
  'staff.manage',
  'client.contact',
  'client.write',
  'job.read',
  'job.write',
  'plan.write',
  'price.read',
  'price.write',
  'approval.record',
  // Decide what the firm allows, take its data out, read who looked, delete it.
  'firm.data',
]);
export type FirmNeed = z.infer<typeof FirmNeed>;

const ALL = FirmNeed.options;
export const FIRM_ROLE_CAN: Record<FirmRole, readonly FirmNeed[]> = {
  owner: ALL,
  /** Everything but the firm's own business details and its data as a whole; they manage the roles below theirs. */
  manager: ALL.filter((n) => n !== 'firm.edit' && n !== 'firm.data'),
  estimator: [
    'firm.read',
    'client.contact',
    'client.write',
    'job.read',
    'job.write',
    'price.read',
    'price.write',
  ],
  /** Draws; sees a client's name, never how to reach them, and no prices. */
  designer: ['firm.read', 'job.read', 'plan.write'],
  /** Reads the work and its prices; never a client's contact or the private note. */
  viewer: ['firm.read', 'job.read', 'price.read'],
};
export const firmRoleCan = (role: FirmRole, need: FirmNeed): boolean =>
  FIRM_ROLE_CAN[role].includes(need);

/** The roles a person may give, change or take away: an owner any, a manager those below theirs. */
export const FIRM_ROLE_MANAGES: Record<FirmRole, readonly FirmRole[]> = {
  owner: FirmRole.options,
  manager: ['estimator', 'designer', 'viewer'],
  estimator: [],
  designer: [],
  viewer: [],
};

// -- the firm ---------------------------------------------------------------------------------

/** The business details printed on the firm's quotes, in the words a professional's use. */
export const FirmDetails = QuoteProfilePut.omit({ logo_file_id: true }).strict();
export type FirmDetails = z.infer<typeof FirmDetails>;

export const FirmCreate = z.object({ business_name: FirmDetails.shape.business_name }).strict();
export type FirmCreate = z.infer<typeof FirmCreate>;

export const FirmSummary = z.object({ id: uuid, name: z.string(), role: FirmRole }).strict();
export type FirmSummary = z.infer<typeof FirmSummary>;
export const FirmInvite = z
  .object({ id: uuid, firm_name: z.string(), role: FirmRole, invited_by: z.string().nullable() })
  .strict();
export type FirmInvite = z.infer<typeof FirmInvite>;
export const FirmList = z
  .object({ firms: z.array(FirmSummary), invites: z.array(FirmInvite) })
  .strict();
export type FirmList = z.infer<typeof FirmList>;

export const Firm = FirmSummary.extend({
  /** Null for a role that sees no prices: the details hold how the firm is paid. */
  details: FirmDetails.nullable(),
  /** The rate library of the professional the firm is linked to can be used in its quotes. */
  has_rates: z.boolean(),
}).strict();
export type Firm = z.infer<typeof Firm>;

// -- staff ------------------------------------------------------------------------------------

export const FirmMember = z
  .object({
    id: uuid,
    /** First name; null for a number with no account yet. */
    name: z.string().nullable(),
    /** Only for the people who manage staff, and only until the person joins. */
    phone_last4: z.string().nullable(),
    role: FirmRole,
    status: z.enum(['invited', 'active']),
    is_you: z.boolean(),
  })
  .strict();
export type FirmMember = z.infer<typeof FirmMember>;
export const FirmMemberList = z.object({ data: z.array(FirmMember) }).strict();
export type FirmMemberList = z.infer<typeof FirmMemberList>;
export const FirmMemberInvite = z
  .object({ phone: z.string().trim().min(8).max(20), role: FirmRole })
  .strict();
export type FirmMemberInvite = z.infer<typeof FirmMemberInvite>;
export const FirmMemberPatch = z.object({ role: FirmRole }).strict();
export type FirmMemberPatch = z.infer<typeof FirmMemberPatch>;

// -- private clients --------------------------------------------------------------------------

/** One way to reach them at most. There is no field for an address or an identity number. */
export const FirmClientContact = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('phone'),
      value: z
        .string()
        .trim()
        .regex(/^\+?[0-9][0-9 -]{6,18}$/),
    })
    .strict(),
  z.object({ kind: z.literal('email'), value: z.email().max(200) }).strict(),
]);
export type FirmClientContact = z.infer<typeof FirmClientContact>;
export const FirmClientPut = z
  .object({ name: named(80), contact: FirmClientContact.nullable(), note: text(500) })
  .strict();
export type FirmClientPut = z.infer<typeof FirmClientPut>;
export const FirmClient = z
  .object({
    id: uuid,
    name: z.string(),
    /** Absent for a role that may not see how to reach a client. */
    contact: FirmClientContact.nullable().optional(),
    note: z.string().optional(),
    jobs: z.number().int().min(0),
    removed: z.boolean(),
  })
  .strict();
export type FirmClient = z.infer<typeof FirmClient>;
export const FirmClientList = z.object({ data: z.array(FirmClient) }).strict();
export type FirmClientList = z.infer<typeof FirmClientList>;

// -- approvals --------------------------------------------------------------------------------

/** The only words for an outside client's agreement. The client never approved in Tatva. */
export const RECORDED_BY_FIRM = 'Recorded by the firm';
export const FirmProofKind = z.enum(['signed_copy', 'email', 'message', 'phone', 'in_person']);
export type FirmProofKind = z.infer<typeof FirmProofKind>;
export const FirmApprovalCreate = z
  .object({
    /** The total the person read before recording, so another version is never approved by mistake. */
    total_paise: z.number().int().min(0),
    fee_option_id: uuid.optional(),
    approved_on: z.iso.date(),
    proof_kind: FirmProofKind,
    proof_note: text(280),
  })
  .strict();
export type FirmApprovalCreate = z.infer<typeof FirmApprovalCreate>;
export const FirmApproval = z
  .object({
    label: z.literal(RECORDED_BY_FIRM),
    version: z.number().int().min(1),
    /** The staff member who wrote it down. */
    recorded_by: z.string(),
    recorded_at: z.iso.datetime(),
    approved_on: z.iso.date(),
    proof_kind: FirmProofKind,
    proof_note: z.string(),
    total: Money,
  })
  .strict();
export type FirmApproval = z.infer<typeof FirmApproval>;

// -- outside jobs -----------------------------------------------------------------------------

export const FirmJobCreate = z.object({ title: named(80), client_id: uuid }).strict();
export type FirmJobCreate = z.infer<typeof FirmJobCreate>;
export const FirmJobPatch = z.object({ title: named(80) }).strict();
export type FirmJobPatch = z.infer<typeof FirmJobPatch>;
export const FirmJobClose = z.object({ outcome: z.enum(['done', 'dropped']) }).strict();
export type FirmJobClose = z.infer<typeof FirmJobClose>;

export const FirmQuoteState = z.enum(['draft', 'final', 'approved', 'replaced']);
export type FirmQuoteState = z.infer<typeof FirmQuoteState>;
export const FirmJobStatus = z.enum(['open', 'approved', 'done', 'dropped']);
export type FirmJobStatus = z.infer<typeof FirmJobStatus>;
export const FirmJobSummary = z
  .object({
    id: uuid,
    title: z.string(),
    /** Always `external`: a marketplace job is never read here. */
    kind: z.literal('external'),
    client: z.object({ id: uuid, name: z.string() }).strict(),
    status: FirmJobStatus,
    updated_at: z.iso.datetime(),
  })
  .strict();
export type FirmJobSummary = z.infer<typeof FirmJobSummary>;
export const FirmJobList = z.object({ data: z.array(FirmJobSummary) }).strict();
export type FirmJobList = z.infer<typeof FirmJobList>;
export const FirmJob = FirmJobSummary.extend({
  started_by: z.string(),
  plans: z.array(
    z
      .object({
        id: uuid,
        title: z.string(),
        version: z.number().int(),
        updated_at: z.iso.datetime(),
      })
      .strict(),
  ),
  /** Absent for a role that may not see prices. */
  quotes: z
    .array(
      z
        .object({
          version: z.number().int(),
          state: FirmQuoteState,
          quote_number: z.string().nullable(),
          total: Money,
          made_final_on: z.iso.date().nullable(),
          approval: FirmApproval.nullable(),
          /** Agreed on the private link, under the name that was typed there. */
          agreed_on_link: z.object({ name: z.string(), at: z.iso.datetime() }).strict().optional(),
          /** The room it proposes. Absent for a quote of the whole job. */
          room: z.string().optional(),
        })
        .strict(),
    )
    .optional(),
}).strict();
export type FirmJob = z.infer<typeof FirmJob>;

/** A plan of the job: a new scene, or a copy of one of the person's own plans as it is now. */
export const FirmJobPlanCreate = z.union([
  CreatePlan.pick({ scene: true }).strict(),
  z.object({ copy_plan_id: uuid }).strict(),
]);
export type FirmJobPlanCreate = z.infer<typeof FirmJobPlanCreate>;
export const FirmJobPlanMade = z.object({ plan_id: uuid }).strict();
export type FirmJobPlanMade = z.infer<typeof FirmJobPlanMade>;

/** Takes the plan's quantities; a rate is typed or comes from the firm's own library. */
export const FirmFillFromPlan = z.object({ plan_id: uuid }).strict();
export type FirmFillFromPlan = z.infer<typeof FirmFillFromPlan>;
export const FirmFilled = z
  .object({ plan_version: z.number().int(), added: z.number().int(), skipped: z.number().int() })
  .strict();
export type FirmFilled = z.infer<typeof FirmFilled>;
export const FirmFinalise = z.object({ change_reason: text(280).min(5).optional() }).strict();
export type FirmFinalise = z.infer<typeof FirmFinalise>;

export const FIRM_WORDS = Object.freeze({
  title: 'Your firm',
  startHelp:
    'For quotes and plans you make for clients who are not on Tatva, on your own or with your staff.',
  /** Nobody is told by Tatva: the invitation waits on the person's own page. */
  inviteHelp: 'Tatva sends them nothing. Tell them yourself; the invitation waits for 30 days.',
  outside: 'Outside client',
  /** Beside every action on an outside job that makes something. */
  nothingSent: 'Tatva sends nothing to your client.',
  finalise: 'Make this version final',
  finalised: (n: string | null) => (n ? `${n} is final` : 'This version is final'),
  finaliseBody:
    'It gets its number and can no longer be changed. Nothing is sent: share the PDF or a link yourself.',
  detailsHelp: 'Printed on every quote of the firm. Saved once.',
  backToJob: 'Back to the job',
  finaliseCheck: 'Before you make it final',
  detailsNeeded: 'Add your business details before you make it final.',
  /** On the link an outside client opens. */
  linkAnswer: (firm: string | null) =>
    `To agree, or to ask for a change, tell ${firm ?? 'the firm'} directly. This page is for reading.`,
  optionAgreed: 'Chosen option',
  recorded: RECORDED_BY_FIRM,
  recordedLine: (name: string, day: string) => `${RECORDED_BY_FIRM}: ${name}, ${day}`,
  recordTitle: 'Record that your client agreed',
  recordBody: 'Write down how they told you.',
  recordNote: 'This is the firm’s own record. The client did not approve anything in Tatva.',
  proof: {
    signed_copy: 'Signed copy',
    email: 'Email',
    message: 'Message',
    phone: 'Phone call',
    in_person: 'In person',
  } satisfies Record<FirmProofKind, string>,
  roles: {
    owner: 'Owner',
    manager: 'Manager',
    estimator: 'Estimator',
    designer: 'Designer',
    viewer: 'Viewer',
  } satisfies Record<FirmRole, string>,
  roleHelp: {
    owner: 'Everything, with the business details and other owners',
    manager: 'Staff, clients, jobs, plans, quotes and approvals',
    estimator: 'Clients, jobs and quotes',
    designer: 'Plans. No prices, and no client phone or email',
    viewer: 'Reads jobs and quotes. No client phone or email',
  } satisfies Record<FirmRole, string>,
  status: {
    open: 'Open',
    approved: 'Agreed',
    done: 'Done',
    dropped: 'Dropped',
  } satisfies Record<FirmJobStatus, string>,
  quote: {
    draft: 'Draft',
    final: 'Final',
    approved: RECORDED_BY_FIRM,
    replaced: 'Replaced by a newer version',
  } satisfies Record<FirmQuoteState, string>,
  lastOwner: 'A firm always needs an owner. Make someone else an owner first.',
  clientPrivate: 'Only your firm sees this. It is never shown on the quote or given to Tatva AI.',
});

// -- what a firm allows, its export and its deletion ---------------------------------

/**
 * What a firm decides. Running the service is needed and is not a choice; how the pages are used is
 * not measured, only the tasks its own people time by hand; and training is not a value
 * here, so it cannot be asked for, set or stored.
 */
export const FirmPermissionPurpose = z.enum(['ai', 'support', 'measure']);
export type FirmPermissionPurpose = z.infer<typeof FirmPermissionPurpose>;

/** The version of the words the owner read. A draft: a lawyer has not reviewed them. */
export const FIRM_PRIVACY_WORDING = 'draft-2026-12-27';

const at = z.iso.datetime({ offset: true });
export const FirmPermissionPut = z
  .object({ allowed: z.boolean(), wording_version: z.literal(FIRM_PRIVACY_WORDING) })
  .strict();
export type FirmPermissionPut = z.infer<typeof FirmPermissionPut>;

export const FirmPermissionNow = z
  .object({
    allowed: z.boolean(),
    /** When and by whom it was last answered; null while nobody has. */
    decided_at: at.nullable(),
    decided_by: z.string().nullable(),
  })
  .strict();
export type FirmPermissionNow = z.infer<typeof FirmPermissionNow>;

export const FirmDataExport = z
  .object({
    id: uuid,
    status: z.enum(['queued', 'building', 'ready', 'failed', 'expired']),
    created_at: at,
    expires_at: at.nullable(),
    byte_size: z.number().int().min(0).nullable(),
    error_code: z.enum(['too_large', 'build']).nullable(),
    /** A link that works for five minutes; only on a ready copy that is read by itself. */
    url: z.string().nullable(),
  })
  .strict();
export type FirmDataExport = z.infer<typeof FirmDataExport>;

export const FirmDataCount = z.object({ what: z.string(), rows: z.number().int().min(0) }).strict();
export type FirmDataCount = z.infer<typeof FirmDataCount>;

export const FirmDeletion = z
  .object({ id: uuid, requested_at: at, execute_after: at, requested_by: z.string().nullable() })
  .strict();
export type FirmDeletion = z.infer<typeof FirmDeletion>;

export const FirmPrivacy = z
  .object({
    ai: FirmPermissionNow,
    support: FirmPermissionNow,
    /** Timing tasks for the test. Null while `lab_pilot_measure` is off: there is no timer. */
    measure: FirmPermissionNow.nullable(),
    /** Providers a person at Tatva has approved for firms, with what their terms say. Empty: AI work
     * of a firm goes nowhere, whatever the firm allows. */
    ai_providers: z.array(
      z
        .object({
          route: z.string(),
          use: z.string(),
          keeps: z.string(),
          location: z.string(),
          read_on: z.iso.date(),
        })
        .strict(),
    ),
    /** Days after which the words and answers of AI requests are emptied. */
    ai_text_days: z.number().int(),
    last_export: FirmDataExport.nullable(),
    deletion: FirmDeletion.nullable(),
  })
  .strict();
export type FirmPrivacy = z.infer<typeof FirmPrivacy>;

/** What a deletion would take, and how long there is to change one's mind. */
export const FirmDeletionPreview = z
  .object({
    firm_name: z.string(),
    wait_days: z.number().int(),
    counts: z.array(FirmDataCount),
    people: z.number().int(),
    /** Null while nobody has decided how long backups are kept. */
    backup_days: z.number().int().nullable(),
  })
  .strict();
export type FirmDeletionPreview = z.infer<typeof FirmDeletionPreview>;
export const FirmDeletionCreate = z.object({ firm_name: z.string().max(120) }).strict();
export type FirmDeletionCreate = z.infer<typeof FirmDeletionCreate>;

export const FirmDeletionReport = z
  .object({
    id: uuid,
    completed_at: at,
    counts: z.array(FirmDataCount),
    files_marked: z.number().int().min(0),
    /** The day the last backup that still holds the firm is gone; null while the period is not set. */
    backups_gone_on: z.iso.date().nullable(),
  })
  .strict();
export type FirmDeletionReport = z.infer<typeof FirmDeletionReport>;

export const FirmAccessEntry = z
  .object({
    at,
    /** A plain sentence without its subject, for example "looked at the firm for support". */
    what: z.string(),
    who: z.string(),
    /** Only for Tatva support, who must give one. */
    reason: z.string().nullable(),
  })
  .strict();
export type FirmAccessEntry = z.infer<typeof FirmAccessEntry>;
export const FirmAccessHistory = z.object({ data: z.array(FirmAccessEntry) }).strict();
export type FirmAccessHistory = z.infer<typeof FirmAccessHistory>;
