import type { RoomType } from '@tatva/contracts';

/** HZ-09 on the web: the words of the consultation form and the thread (the phone's). */
export const CONSULT_COPY = {
  title: 'Request a consultation',
  intro: 'Tell the professional about the room once. They can answer in one reply.',
  room: 'Room',
  area: 'Area in square feet (optional)',
  budget: 'Budget',
  timeline: 'When do you want to start',
  pincode: 'Pincode (optional)',
  mode: 'How would you like to meet',
  times: 'Times that suit you (up to three, optional)',
  day: 'Day',
  part: 'Part of the day',
  addTime: 'Add a time',
  remove: 'Remove',
  message: 'Your message (optional, up to 500 characters)',
  messageHint: 'Do not put a phone number here.',
  sharedNothing: 'Nothing from your project is shared unless you tick it.',
  send: 'Send request',
  sending: 'Sending',
  choose: 'Choose',
  needRoom: 'Choose a room.',
  needBudget: 'Choose a budget range.',
  needTimeline: 'Choose a timeline.',
  badPincode: 'A pincode is six digits and does not start with 0.',
  badArea: 'Area is a number from 20 to 100000.',
  failed: 'Could not send. Your answers are kept. Try again.',
  limit: 'You have sent the most new requests for today. Try again tomorrow.',
  closed: 'This professional declined recently. You can write to them again later.',
  blocked: "You can't message this professional.",
  notAvailable: 'Consultation requests are not open yet.',
  signIn: 'Sign in to send a request.',
  sent: 'Sent. Their reply appears in your messages.',
  threadTitle: 'Messages',
  threadEmpty: 'No messages yet.',
  reply: 'Your reply',
  sendReply: 'Send',
  other: 'Open Tatva to see this part of the conversation.',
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
  other: 'Something else',
};

export const PART_LABELS = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
} as const;

/** The words for a refused send, by the server's error code or rule. */
export function sendRefusal(
  status: number,
  code: string,
  details: Record<string, unknown>,
): string {
  const rule = typeof details.rule === 'string' ? details.rule : '';
  if (status === 429 || rule === 'consultation_daily_limit') return CONSULT_COPY.limit;
  if (rule === 'enquiry_closed' || rule === 'declined_recently') return CONSULT_COPY.closed;
  if (code === 'BLOCKED' || rule === 'blocked') return CONSULT_COPY.blocked;
  return CONSULT_COPY.failed;
}
