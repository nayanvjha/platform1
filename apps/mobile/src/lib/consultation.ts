import {
  CONSULTATION_MODE_LABELS,
  CONSULTATION_TIMELINE_LABELS,
  ConsultationCreated,
  type ConsultationCreate,
  type ConsultationMode,
  type ConsultationPart,
  type ConsultationTimeline,
  type ConsultationWindow,
} from '@tatva/contracts';
import { api } from '@/lib/api';
import { featureOn, type Features } from '@/lib/features';
import { BUDGET_BANDS } from '@/lib/pro-registration';
import type { EnquiryProblem } from '@/lib/messaging';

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
};

export const CONSULT_COPY = {
  title: 'Request a consultation',
  action: 'Request a consultation',
  room: 'Room',
  area: 'Area in square feet',
  budget: 'Budget',
  timeline: 'When do you want to start',
  pincode: 'Pincode',
  mode: 'How would you like to meet',
  times: 'Times that suit you',
  timesHelper: 'Up to three. Optional.',
  addTime: 'Add a time',
  day: 'Day',
  part: 'Part of the day',
  remove: 'Remove',
  message: 'Your message',
  messageHelper: 'Optional. Up to 500 characters. Do not put a phone number here.',
  repliesWithin: (when: string) => `They usually reply ${when}`,
  newToTatva: 'New to Tatva. No reply time yet.',
  sharedNothing: 'Nothing from your project is shared unless you tick it.',
  send: 'Send request',
  sentToast: (reply: string | null) => (reply ? `Sent. They usually reply ${reply}` : 'Sent.'),
  offline: 'You are offline. Connect to send.',
  needRoom: 'Choose a room.',
  needBudget: 'Choose a budget range.',
  needTimeline: 'Choose a timeline.',
  badPincode: 'A pincode is six digits and does not start with 0.',
  badArea: 'Area is a number from 20 to 100000.',
  failed: 'Could not send. Your answers are kept. Try again.',
  limit: 'You have sent the most new requests for today. Try again tomorrow.',
  closed: 'This professional declined recently. You can write to them again later.',
  blocked: "You can't message this professional.",
} as const;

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
  ['other', 'Other'],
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

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** The next seven days, as the choices for a time window: Today, Tomorrow, then the weekday. */
export function dayOptions(from: Date = new Date()): { value: string; label: string }[] {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i);
    const label = i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : `${DAY[d.getDay()]} ${d.getDate()}`;
    return { value: ymd(d), label };
  });
}

export const windowLabel = (w: ConsultationWindow, from: Date = new Date()): string => {
  const day = dayOptions(from).find((d) => d.value === w.date)?.label ?? w.date;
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
    case 'offline':
      return CONSULT_COPY.offline;
    default:
      return CONSULT_COPY.failed;
  }
}
