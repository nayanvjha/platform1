import {
  CONSULTATION_DAYS_AHEAD,
  CONSULTATION_MODE_LABELS,
  CONSULTATION_TIMELINE_LABELS,
  ConsultationCreated,
  ConsultationRequest,
  consultationPrefill,
  type ConsultationCreate,
  type ConsultationMode,
  type ConsultationPart,
  consultationPartsLeft,
  type ConsultationRespond,
  type ConsultationTimeline,
  ConsultationWindow as ConsultationWindowSchema,
  type ConsultationWindow,
  type ErrorCode,
  type ProjectContext,
  type RoomType,
} from '@tatva/contracts';
import { api, ApiError } from '@/lib/api';
import { featureOn, type Features } from '@/lib/features';
import { BUDGET_BANDS } from '@/lib/pro-registration';
import { drafts, type EnquiryProblem } from '@/lib/messaging';

/**
 * HZ-09 on the phone: a structured consultation request that carries the project, behind
 * `mvx_consultation`. The request goes as the first message of the one conversation with the
 * professional; the server writes the plain-text message and keeps the facts.
 */
export const consultationOn = (f: Features) => featureOn(f, 'mvx_consultation');

export const consultationApi = {
  create: (body: ConsultationCreate, idempotencyKey: string) =>
    api.request('/conversations/consultation', {
      method: 'POST',
      body,
      schema: ConsultationCreated,
      idempotencyKey,
      screenId: 'SCR-55',
    }),
  /** The request on a conversation, for either side; 404 when there is none. */
  get: (conversationId: string) =>
    api.request(`/conversations/${encodeURIComponent(conversationId)}/consultation`, {
      schema: ConsultationRequest,
      screenId: 'M-02',
    }),
  /** The professional accepts one of the times asked for, or suggests another. */
  respond: (conversationId: string, body: ConsultationRespond) =>
    api.request(`/conversations/${encodeURIComponent(conversationId)}/consultation/respond`, {
      method: 'POST',
      body,
      schema: ConsultationRequest,
      screenId: 'M-02',
    }),
};

// -----------------------------------------------------------------------------------------------
// The unsent answers, on this phone only (FR-8, AC-7): one per professional, cleared once sent.

export interface ConsultationDraft {
  room: string | null;
  area: string;
  budget: string | null;
  timeline: string | null;
  /** Where the work is: one of the listed areas, or empty. */
  locality: string;
  pincode: string;
  mode: string;
  windows: ConsultationWindow[];
  message: string;
}
export const EMPTY_DRAFT: ConsultationDraft = {
  room: null,
  area: '',
  budget: null,
  timeline: null,
  locality: '',
  pincode: '',
  mode: 'message_first',
  windows: [],
  message: '',
};

/** What a kept draft may bring back: known answers only, and no day that has gone by. */
export function readDraft(text: string | null): ConsultationDraft | null {
  if (!text) return null;
  let d: Partial<Record<keyof ConsultationDraft, unknown>>;
  try {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object') return null;
    d = parsed;
  } catch {
    return null;
  }
  const one = (v: unknown, of: { value: string }[]) =>
    typeof v === 'string' && of.some((o) => o.value === v) ? v : null;
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  return {
    room: one(d.room, ROOM_OPTIONS),
    area: str(d.area),
    budget: one(d.budget, BUDGET_OPTIONS),
    timeline: one(d.timeline, TIMELINE_OPTIONS),
    locality: str(d.locality),
    pincode: str(d.pincode),
    mode: one(d.mode, MODE_OPTIONS) ?? EMPTY_DRAFT.mode,
    windows: Array.isArray(d.windows)
      ? d.windows
          .flatMap((w) => {
            const ok = ConsultationWindowSchema.safeParse(w);
            return ok.success && windowOpen(ok.data) ? [ok.data] : [];
          })
          .slice(0, 3)
      : [],
    message: str(d.message).slice(0, 500),
  };
}

const draftKey = (slug: string) => `consultation-${slug}`;
/** A guest's answers while they sign in. In memory: kept drafts are named for an account. */
let guestDraft: { slug: string; text: string } | null = null;
export const consultationDrafts = {
  async read(slug: string): Promise<ConsultationDraft | null> {
    if (guestDraft?.slug === slug) return readDraft(guestDraft.text);
    return readDraft(await drafts.read(draftKey(slug)));
  },
  write(slug: string, d: ConsultationDraft): void {
    drafts.write(
      draftKey(slug),
      JSON.stringify(d) === JSON.stringify(EMPTY_DRAFT) ? '' : JSON.stringify(d),
    );
  },
  holdForSignIn(slug: string, d: ConsultationDraft): void {
    guestDraft = { slug, text: JSON.stringify(d) };
  },
  clear(slug: string): void {
    if (guestDraft?.slug === slug) guestDraft = null;
    drafts.clear(draftKey(slug));
  },
};

export const CONSULT_COPY = {
  title: 'Request a consultation',
  action: 'Request a consultation',
  room: 'Room',
  area: 'Area in square feet',
  budget: 'Budget',
  timeline: 'When do you want to start',
  locality: 'Where is the work?',
  noLocality: 'Not chosen',
  pincode: 'Pincode',
  fromProject: 'From your project',
  mode: 'How would you like to meet',
  times: 'Times that suit you',
  timesHelper: 'Up to three. Optional.',
  addTime: 'Add a time',
  day: 'Day',
  anotherDay: 'Another date',
  dayRange: `Choose a day from today, at most ${CONSULTATION_DAYS_AHEAD} days ahead.`,
  part: 'Part of the day',
  remove: 'Remove',
  message: 'Your message',
  messageHelper: 'Optional. Up to 500 characters. Do not put a phone number here.',
  fromNotes: (used: number, total: number) =>
    used < total
      ? `The first ${used} of your ${total} moodboard notes fit here. Change anything before you send.`
      : 'From your moodboard notes. Change anything before you send.',
  notesKept: 'Your message from before is still here.',
  notesUse: 'Use my moodboard notes instead',
  notesFailed: 'Your moodboard notes did not load.',
  notesRetry: 'Load the notes again',
  newToTatva: 'New to Tatva. No reply time yet.',
  sharedNothing: 'Nothing from your project is shared unless you tick it.',
  sharedOff: 'Nothing from your project is shared. Only these answers are sent.',
  send: 'Send request',
  sentToast: (reply: string | null) => (reply ? `Sent. ${reply}` : 'Sent.'),
  offline: 'You are offline. Your answers are kept on this phone. Connect to send.',
  restored: 'Your answers from before are here.',
  prefilled: 'What your project already knows is filled in. Change anything you like.',
  forProject: (name: string) => `For your project ${name}. Only you see this.`,
  updateProject: 'Update my project too',
  updateProjectHelper: (name: string) =>
    `Keeps the room, area, budget, start and pincode on ${name}.`,
  conceptChecking: 'A concept you ticked is still being checked. Untick it, or try again later.',
  notOnProject: 'Something you ticked is no longer on this project. Choose what to share again.',
  archived: 'This project is archived. Choose another, or send without it.',
  needRoom: 'Choose a room.',
  needBudget: 'Choose a budget range.',
  needTimeline: 'Choose a timeline.',
  badPincode: 'A pincode is six digits and does not start with 0.',
  badArea: 'Area is a number from 20 to 100000.',
  failed: 'Could not send. Your answers are kept. Try again.',
  limit: 'You have sent the most new requests for today. Try again tomorrow.',
  closed: 'This professional declined recently. You can write to them again later.',
  blocked: "You can't message this professional.",
  notAccepting: 'This professional is not taking new requests right now.',
  gone: 'This professional is no longer on Tatva.',
  suspended: 'Your account cannot send requests right now.',
} as const;

/** The answers a project can fill, as the form holds them. */
export type PrefillField = 'room' | 'area' | 'budget' | 'timeline' | 'locality' | 'pincode';
export type FormPrefill = Partial<Record<PrefillField, string>>;
export function formPrefill(context: ProjectContext | null, room: string | null): FormPrefill {
  if (!context) return {};
  const p = consultationPrefill(context, room as RoomType | null);
  return {
    ...(p.room_type ? { room: p.room_type } : {}),
    ...(p.area_sqft ? { area: String(p.area_sqft) } : {}),
    ...(p.budget_band ? { budget: p.budget_band } : {}),
    ...(p.timeline ? { timeline: p.timeline } : {}),
    ...(p.locality_id ? { locality: p.locality_id } : {}),
    ...(p.pincode ? { pincode: p.pincode } : {}),
  };
}

export const ROOM_OPTIONS: { value: string; label: string }[] = [
  ['living', 'Living room'],
  ['bedroom', 'Bedroom'],
  ['master_bedroom', 'Master bedroom'],
  ['kids_bedroom', "Kids' bedroom"],
  ['kitchen', 'Kitchen'],
  ['dining', 'Dining'],
  ['bathroom', 'Bathroom'],
  ['balcony', 'Balcony'],
  ['study', 'Study'],
  ['pooja', 'Pooja room'],
  ['foyer', 'Foyer'],
  ['utility', 'Utility'],
  // One value for both: a home done as a whole has no room of its own.
  ['other', 'Whole home, or other'],
].map(([value, label]) => ({ value: value!, label: label! }));

export const BUDGET_OPTIONS = BUDGET_BANDS.map((b) => ({ value: b.id, label: b.label }));
export const TIMELINE_OPTIONS = (
  Object.keys(CONSULTATION_TIMELINE_LABELS) as ConsultationTimeline[]
).map((v) => ({ value: v, label: CONSULTATION_TIMELINE_LABELS[v] }));
export const MODE_OPTIONS = (Object.keys(CONSULTATION_MODE_LABELS) as ConsultationMode[]).map(
  (v) => ({ value: v, label: CONSULTATION_MODE_LABELS[v] }),
);
export const PART_OPTIONS: { value: ConsultationPart; label: string }[] = [
  { value: 'morning', label: 'Morning' },
  { value: 'afternoon', label: 'Afternoon' },
  { value: 'evening', label: 'Evening' },
];

/** The parts of a day still to come, for the part picker (all of them until a day is picked). */
export const partOptions = (day: string | null) =>
  day ? PART_OPTIONS.filter((o) => consultationPartsLeft(day).includes(o.value)) : PART_OPTIONS;

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Today as this phone reads it. */
export const todayHere = (from: Date = new Date()) => ymd(from);

/** The next seven days in words, for a window's label: Today, Tomorrow, then the weekday. */
export function dayOptions(from: Date = new Date()): { value: string; label: string }[] {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i);
    const label = i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : `${DAY[d.getDay()]} ${d.getDate()}`;
    return { value: ymd(d), label };
  });
}

const MONTH = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const shortDate = (date: string) => {
  const [, m, d] = date.split('-').map(Number);
  return `${d} ${MONTH[m! - 1]}`;
};

/** Today or later: a day that has gone by can no longer be asked for or accepted. */
export const windowOpen = (w: ConsultationWindow, from: Date = new Date()) => w.date >= ymd(from);

export const windowLabel = (w: ConsultationWindow, from: Date = new Date()): string => {
  const day = dayOptions(from).find((d) => d.value === w.date)?.label ?? shortDate(w.date);
  return `${day}, ${w.part}`;
};

/** A pincode is six digits, not starting with 0. */
export const pincodeOk = (v: string) => /^[1-9][0-9]{5}$/.test(v);

/** What the form still lacks, in the order the screen shows it. Empty when it can be sent. */
export function consultationIssues(f: {
  room: string | null;
  budget: string | null;
  timeline: string | null;
  area: string;
  pincode: string;
}): string[] {
  const out: string[] = [];
  if (!f.room) out.push(CONSULT_COPY.needRoom);
  if (f.area.trim() !== '') {
    const n = Number(f.area);
    if (!Number.isInteger(n) || n < 20 || n > 100000) out.push(CONSULT_COPY.badArea);
  }
  if (!f.budget) out.push(CONSULT_COPY.needBudget);
  if (!f.timeline) out.push(CONSULT_COPY.needTimeline);
  if (f.pincode.trim() !== '' && !pincodeOk(f.pincode.trim())) out.push(CONSULT_COPY.badPincode);
  return out;
}

export function consultationProblem(p: EnquiryProblem): string {
  switch (p.kind) {
    case 'rate_limited':
    case 'limit':
      return CONSULT_COPY.limit;
    case 'declined':
    case 'closed':
      return CONSULT_COPY.closed;
    case 'blocked':
      return CONSULT_COPY.blocked;
    case 'not_accepting':
      return CONSULT_COPY.notAccepting;
    case 'not_found':
      return CONSULT_COPY.gone;
    case 'suspended':
      return CONSULT_COPY.suspended;
    case 'offline':
      return CONSULT_COPY.offline;
    default:
      return CONSULT_COPY.failed;
  }
}

const PROJECT_WORDS: Partial<Record<ErrorCode, string>> = {
  AI_OUTPUT_UNDER_REVIEW: CONSULT_COPY.conceptChecking,
  PROJECT_ARCHIVED: CONSULT_COPY.archived,
};

/** The refusals about the project itself; null for any other failure. */
export function projectProblem(err: unknown): string | null {
  if (!(err instanceof ApiError)) return null;
  const words = PROJECT_WORDS[err.code as ErrorCode];
  if (words) return words;
  if (err.code === 'VALIDATION_FAILED' && JSON.stringify(err.details).includes('not_on_project'))
    return CONSULT_COPY.notOnProject;
  return null;
}

export const CONSULT_ANSWER = {
  title: 'Consultation request',
  answer: 'Answer',
  sheetTitle: 'Answer the request',
  asked: 'Times they asked for',
  accept: (when: string) => `Accept ${when}`,
  passed: 'This day has gone by.',
  another: 'Or suggest another time',
  suggest: 'Suggest a time',
  day: 'Day',
  part: 'Part of the day',
  propose: 'Suggest this time',
  note: 'Your answer is also sent as a message. You can add a call link in the conversation.',
  acceptedToast: 'Accepted. They have been told.',
  proposedToast: 'Suggested. They have been told.',
  failed: 'Could not send your answer. Try again.',
  newer: 'They have sent a newer request. It is shown here now. Check it, then answer.',
} as const;

/** The words for a refused answer. */
export function answerProblem(err: unknown): string {
  const newer =
    err instanceof ApiError &&
    err.code === 'INVALID_STATE' &&
    err.details.reason === 'newer_request';
  return newer ? CONSULT_ANSWER.newer : CONSULT_ANSWER.failed;
}

/** Where the request stands, in words, for the side that reads it. */
export function statusLine(r: ConsultationRequest, pro: boolean, sample = false): string {
  if (sample && r.status === 'requested') return 'Sent to a sample profile. Nobody will answer.';
  switch (r.status) {
    case 'requested':
      return pro ? 'Waiting for your answer' : 'Waiting for their answer';
    case 'accepted': {
      const when = r.accepted_window ? windowLabel(r.accepted_window) : null;
      if (!when) return 'Accepted';
      return pro ? `You accepted ${when}` : `Accepted: ${when}`;
    }
    case 'proposed':
      return pro ? 'You suggested another time' : 'They suggested another time. Reply below.';
    case 'declined':
      return 'Declined';
  }
}

/** HZ-10 section 6: what the client answered, one label and value to a line. An answer left out is not named. */
export function requestFacts(r: ConsultationRequest): { label: string; value: string }[] {
  const named = (list: readonly { value: string; label: string }[], id: string) =>
    list.find((o) => o.value === id)?.label;
  const facts: [string, string | null | undefined][] = [
    ['Room', named(ROOM_OPTIONS, r.room_type)],
    ['Area', r.area_sqft ? `About ${r.area_sqft} sq ft` : null],
    ['Budget', named(BUDGET_OPTIONS, r.budget_band)],
    ['Start', CONSULTATION_TIMELINE_LABELS[r.timeline]],
    ['Pincode', r.pincode],
    ['Meet', CONSULTATION_MODE_LABELS[r.mode]],
    ['Times asked for', r.windows.map((w) => windowLabel(w)).join('\n')],
  ];
  return facts.flatMap(([label, value]) => (value ? [{ label, value }] : []));
}
