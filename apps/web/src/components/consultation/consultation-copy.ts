import {
  CONSULTATION_DAYS_AHEAD,
  CONSULTATION_MODE_LABELS,
  CONSULTATION_TIMELINE_LABELS,
  type ConsultationRequest,
  type ConsultationWindow,
  type ConversationDetail,
  type Message,
  type RoomType,
} from '@tatva/contracts';
import { BUDGET_BANDS } from '@/lib/pro-registration';

/** HZ-09 on the web: the words of the consultation form and the thread (the phone's). */
export const CONSULT_COPY = {
  lookTitle: 'The look',
  lookRemove: 'Remove the look',
  title: 'Request a consultation',
  intro: (name: string) => `Tell ${name} about the room once. They can answer in one reply.`,
  introSample: 'Fill in the form to see how a request works.',
  newToTatva: 'New to Tatva. No reply time yet.',
  sampleNote: 'This is a sample profile, for trying Tatva. Nobody will answer it.',
  room: 'Room',
  area: 'Area in square feet (optional)',
  budget: 'Budget',
  timeline: 'When do you want to start',
  locality: 'Where is the work? (optional)',
  noLocality: 'Not chosen',
  pincode: 'Pincode (optional)',
  fromProject: 'From your project',
  fromNotes: (used: number, total: number) =>
    used < total
      ? `The first ${used} of your ${total} moodboard notes fit here. Change anything before you send.`
      : 'From your moodboard notes. Change anything before you send.',
  notesUse: 'Use my moodboard notes instead',
  notesFailed: 'Your moodboard notes did not load.',
  notesRetry: 'Load the notes again',
  prefilled: 'What your project already knows is filled in. Change anything you like.',
  mode: 'How would you like to meet',
  times: 'Times that suit you (up to three, optional)',
  day: 'Day',
  anotherDay: 'Another date',
  part: 'Part of the day',
  addTime: 'Add a time',
  remove: 'Remove',
  message: 'Your message (optional, up to 500 characters)',
  messageHint: 'Do not put a phone number here.',
  sharedNothing: 'Nothing from your project is shared. Only these answers are sent.',
  sharedTicked: 'Only these answers and what you ticked are sent.',
  project: 'Your project',
  noProject: 'No project',
  projectHint: 'Linked for you only. The professional does not see the project.',
  projectHintShare: 'Linked for you only. The professional sees only what you tick to share.',
  updateProject: 'Update my project too',
  updateProjectHint: (name: string) =>
    `Keeps the room, area, budget, start and pincode on ${name}.`,
  share: 'Share from this project (optional)',
  shareBrief: 'The brief',
  shareFailed: 'Could not read what this project has to share. You can still send the request.',
  nothingToShare: 'This project has nothing to share yet.',
  conceptChecking: 'A concept you ticked is still being checked. Untick it, or try again later.',
  notOnProject: 'Something you ticked is no longer on this project. Choose again.',
  projectGone: 'This project cannot be used. Choose another, or send without it.',
  archived: 'This project is archived. Choose another, or send without it.',
  send: 'Send request',
  sending: 'Sending',
  choose: 'Choose',
  needRoom: 'Choose a room.',
  needBudget: 'Choose a budget range.',
  needTimeline: 'Choose a timeline.',
  badPincode: 'A pincode is six digits and does not start with 0.',
  badArea: 'Area is a number from 20 to 100000.',
  offline: 'You are offline. Your answers are kept in this tab. Connect and send again.',
  failed: 'Could not send. Your answers are kept. Try again.',
  limit: 'You have sent the most new requests for today. Try again tomorrow.',
  closed: 'This professional declined recently. You can write to them again later.',
  blocked: "You can't message this professional.",
  notAccepting: 'This professional is not taking new requests right now.',
  self: 'This is your own profile.',
  role: 'Switch to your homeowner profile in the Tatva app to send a request.',
  pastDay: `Choose a day from today, at most ${CONSULTATION_DAYS_AHEAD} days ahead.`,
  sameTime: 'Choose a different time for each.',
  notAvailable: 'Consultation requests are not open yet.',
  signIn: 'Sign in to send a request. Your answers are kept in this tab.',
  signInLink: 'Sign in',
  threadTitle: 'Messages',
  threadEmpty: 'No messages yet.',
  reply: 'Your reply',
  sendReply: 'Send',
  other: 'Open Tatva to see this part of the conversation.',
  replyFailed: 'Could not send. Your words are kept. Try again.',
  replyRole: 'Switch to the profile this conversation belongs to in the Tatva app to reply.',
  quickly: 'You are sending messages quickly. Wait a little and try again.',
  readOnly: 'You can read this conversation but not write in it.',
  threadGone: 'This conversation is not available.',
  cardTitle: 'Consultation request',
  accept: (when: string) => `Accept ${when}`,
  dayPassed: (when: string) => `${when}. This day has passed.`,
  propose: 'Suggest this time',
  answerHint: 'Your answer is sent as a message in this conversation. You can also reply below.',
  answerChanged: 'This request has already been answered, or the time is not open any more.',
  answerNewer: 'They have sent a newer request. It is shown here now. Check it, then answer.',
  answerFailed: 'Could not send your answer. Try again.',
  loading: 'Loading',
  tryAgain: 'Try again',
  earlier: 'Show earlier messages',
  them: 'Them',
  hidden: 'This message is hidden.',
  reported: 'You reported this message.',
  openDesign: 'Open the room design',
  joinCall: (host: string) => `Join the video call on ${host}`,
  linkReplaced: 'An earlier call link, replaced by a newer one.',
  systemDeclined: 'This request was declined.',
  declinedWhy: (reason: string) => `This request was declined. Reason: ${reason}.`,
  findOthers: 'Find other professionals',
  linkOpen: 'Send a call link',
  linkField: 'Call link',
  linkHint: 'A Google Meet or Zoom link that starts with https://. The call happens outside Tatva.',
  linkSend: 'Send link',
  linkInvalid: 'Use a Google Meet or Zoom link that starts with https://.',
  declineOpen: 'Decline this request',
  declineReason: 'Reason',
  declineNote: 'Add a note (optional)',
  declineNoteNeeded: 'Add a note',
  declineHint: 'They are told politely and this conversation closes. They can ask again later.',
  declineSend: 'Decline request',
  declineGone: "You have already replied, so this can't be declined.",
  declineFailed: 'Could not decline. Try again.',
  needReason: 'Choose a reason.',
  needNote: 'Write a short note.',
  cancel: 'Cancel',
  planCard: (title: string, version: number) => `Plan: ${title}, version ${version}`,
  boardCard: (title: string) => `Board: ${title}`,
  briefCard: 'The brief',
  sharedFrom: (project: string) => `Shared from ${project}`,
  openPlan: 'Open the plan',
  openInApp: 'Open the Tatva app to see it.',
  noLongerShared: 'No longer shared.',
  systemOther: 'The conversation was updated.',
  threadFailed: "The conversation didn't load. Try again.",
} as const;

export const ROOM_LABELS: Record<RoomType, string> = {
  living: 'Living room',
  bedroom: 'Bedroom',
  master_bedroom: 'Master bedroom',
  kids_bedroom: "Kids' bedroom",
  kitchen: 'Kitchen',
  dining: 'Dining',
  bathroom: 'Bathroom',
  balcony: 'Balcony',
  study: 'Study',
  pooja: 'Pooja room',
  foyer: 'Foyer',
  utility: 'Utility',
  other: 'Whole home, or something else',
};

export const PART_LABELS = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
} as const;

/** The words for a refused send, by the server's error code. */
export function sendRefusal(status: number, code: string): string {
  switch (code) {
    case 'CONVERSATION_CLOSED':
      return CONSULT_COPY.closed;
    case 'BLOCKED':
      return CONSULT_COPY.blocked;
    case 'PRO_NOT_ACCEPTING':
      return CONSULT_COPY.notAccepting;
    case 'SELF_TARGET':
      return CONSULT_COPY.self;
    case 'ROLE_REQUIRED':
      return CONSULT_COPY.role;
    case 'NETWORK':
      return CONSULT_COPY.offline;
    default:
      return status === 429 ? CONSULT_COPY.limit : CONSULT_COPY.failed;
  }
}

/** The words for a refused reply in the thread. */
export function replyRefusal(code: string): string {
  if (code === 'RATE_LIMITED') return CONSULT_COPY.quickly;
  if (code === 'ROLE_REQUIRED') return CONSULT_COPY.replyRole;
  if (code === 'BLOCKED' || code === 'CONVERSATION_CLOSED' || code === 'ACCOUNT_SUSPENDED')
    return CONSULT_COPY.readOnly;
  return CONSULT_COPY.replyFailed;
}

/** The words for a refused answer to the request. */
export function answerRefusal(status: number, code: string): string {
  if (status === 400) return CONSULT_COPY.answerChanged;
  if (code === 'INVALID_STATE') return CONSULT_COPY.answerNewer;
  const words = replyRefusal(code);
  return words === CONSULT_COPY.replyFailed ? CONSULT_COPY.answerFailed : words;
}

/** Today in India, as the server reads a day. */
export const todayInIndia = (now: Date = new Date()) =>
  new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);

/** "Usually replies in 3 hours", only when the server sends a median. */
export function replyTime(seconds: number | null): string | null {
  if (seconds === null) return null;
  const say = (n: number, unit: string) => `Usually replies in ${n} ${unit}${n === 1 ? '' : 's'}`;
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return say(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  return hours < 24 ? say(hours, 'hour') : say(Math.round(hours / 24), 'day');
}

export const windowWords = (w: ConsultationWindow) =>
  `${new Date(`${w.date}T00:00:00Z`).toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })}, ${w.part}`;

/** The request's facts, one to a line. The member's own words are in the first message. */
export function requestFacts(r: ConsultationRequest): string[] {
  const band = BUDGET_BANDS.find((b) => b.id === r.budget_band)?.label;
  return [
    `${ROOM_LABELS[r.room_type]}${r.area_sqft ? `, about ${r.area_sqft} sq ft` : ''}`,
    ...(band ? [`Budget: ${band}`] : []),
    `Start: ${CONSULTATION_TIMELINE_LABELS[r.timeline]}`,
    ...(r.pincode ? [`Pincode: ${r.pincode}`] : []),
    `Meet: ${CONSULTATION_MODE_LABELS[r.mode]}`,
    ...(r.windows.length > 0 ? [`Times: ${r.windows.map(windowWords).join('; ')}`] : []),
  ];
}

/** Where the request stands, for the side that reads it. */
export function requestStatus(r: ConsultationRequest, pro: boolean, sample = false): string {
  if (sample && r.status === 'requested') return 'Sent to a sample profile. Nobody will answer.';
  switch (r.status) {
    case 'requested':
      return pro ? 'Waiting for your answer' : 'Waiting for their answer';
    case 'accepted':
      return r.accepted_window ? `Accepted: ${windowWords(r.accepted_window)}` : 'Accepted';
    case 'proposed':
      return pro ? 'You suggested another time' : 'They suggested another time. Reply below.';
    case 'declined':
      return 'Declined';
  }
}

export function counterpartName(d: ConversationDetail): string {
  const c = d.counterpart;
  if (c.is_former_member) return 'Former member';
  return (c.kind === 'professional' ? c.display_name : c.name) ?? 'Former member';
}

/**
 * How long until the next refresh. 4 seconds while the thread is in use, so a reply sent in the app shows
 * here within 5 (UX-08, INT-08); 12 after two quiet minutes (FR-6 and AC-6: within 15 of being posted);
 * 60 after ten minutes with nothing new and nobody touching the page.
 */
export const refreshDelay = (quietMs: number) =>
  quietMs >= 10 * 60_000 ? 60_000 : quietMs >= 2 * 60_000 ? 12_000 : 4_000;

/**
 * A room design sent into the conversation arrives as words with its address. Only Tatva's own
 * received-design path is taken from it, never the host, so the link always stays on this site.
 */
export const receivedDesignPath = (body: string | null): string | null =>
  /\/rooms\/received\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/.exec(body ?? '')?.[0] ?? null;

/** Messages in server order with no repeats; a newer read of the same message wins. */
export function mergeMessages(current: Message[], incoming: Message[]): Message[] {
  const byId = new Map(current.map((m) => [m.id, m]));
  for (const m of incoming) byId.set(m.id, m);
  return [...byId.values()].sort(
    (a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id),
  );
}
