import {
  AI_PAUSED_TEXT,
  PROVIDER_DOWN_TEXT,
  aiFailureOfRun,
  type AiFailureKind,
} from './ai-failure';
import type { AiAllowanceEntry, AiMemberUsage } from './ai';
import type { GateReason } from './preservation-checks';

/**
 * AI-10 (`mvx_ai_allowance`): what a person reads about their allowance, a run on its way and a run
 * that made nothing. The phone and the web say the same words. No price, plan or pack is ever named:
 * a design costs one use, nothing else.
 */
export const AI_USAGE_COPY = {
  title: 'Your designs with Tatva AI',
  open: 'See your allowance',
  stages: {
    queued: 'In line',
    preparing_brief: 'Reading your choices',
    generating: 'Designing',
    checking: 'Checking the picture',
    saving: 'Saving',
  },
  typical: (seconds: number) => `Usually about ${seconds} seconds.`,
  cancel: 'Cancel',
  cancelling: 'Stopping',
  cancelled: 'Cancelled. No design was used.',
  cancelFailed: 'This could not be stopped. It may be finished already.',
  costGenerate: 'This uses 1 design.',
  recent: 'Recent',
  empty: 'Your designs will appear here.',
  used: (n: number, noun: string) => `Used ${n} ${noun}`,
  noneUsed: (noun: string) => `No ${noun} was used`,
  returned: 'No design was used',
  pending: 'Being made',
  kinds: { room_redesign: 'Room design', room_edit: 'Edit', image_generate: 'Picture' },
  nouns: {
    room_redesign: ['design', 'designs'],
    room_edit: ['edit', 'edits'],
    image_generate: ['picture', 'pictures'],
    room_analysis: ['room photo reading', 'room photo readings'],
    design_brief: ['written brief', 'written briefs'],
    moodboard: ['Tatva AI moodboard', 'Tatva AI moodboards'],
  } as Record<string, readonly [string, string]>,
  noLimit: 'There is no limit on your designs right now.',
  how: 'How it works',
  howLines: [
    'One design uses one from your allowance. An edit uses one edit.',
    'A design that fails, is cancelled or is not allowed gives its use back.',
    'Your allowance fills up again on the date shown.',
    'Looking, comparing, sharing and downloading never use it.',
  ],
  savedDesigns: 'See my saved designs',
  loadFailed: 'Your allowance could not be loaded.',
  retry: 'Try again',
  lastUpdated: (when: string) => `Last updated ${when}.`,
} as const;

/**
 * AI-02: what a person reads about the check that a new design kept their room. Words only, never a
 * value; the count of designs held back is the one number.
 */
export const AI_GATE_COPY = {
  chip: { kept: 'Room kept', drifted: 'Some layout change', unreadable: 'Not checked' },
  /** Read aloud beside "Not kept", where "Room kept" alone would be heard as the same thing. */
  spoken: {
    kept: 'Room check: room kept',
    drifted: 'Room check: some layout change',
    unreadable: 'Room check: not checked',
  },
  panel: {
    kept: 'Walls and openings kept',
    drifted: 'Some changes to the room layout',
    unreadable: 'We could not compare this design with your photo',
  },
  checkNames: { room_lines: 'the lines of the room', windows_doors: 'windows and doors' },
  compared: (names: string) => `Compared with your photo: ${names}.`,
  reportOnly: 'This check is only a note. It did not hide any design.',
  changed: {
    window_moved: 'moved your window',
    door_moved: 'moved your door',
    ceiling_changed: 'changed your ceiling',
    layout_changed: 'changed the layout of your room',
  },
  next: 'Try again, or change what stays.',
  noneKept: 'None of the designs kept your room. Try again, or change what stays.',
  tryAgain: 'Try again',
  changeStays: 'Change what stays',
  why: 'Why was this not shown?',
  whyHow: 'We compare each design with your photo before you see it.',
  whyWhat: {
    window_moved: 'In this one, the window was not where it is in your photo.',
    door_moved: 'In this one, the door was not where it is in your photo.',
    ceiling_changed: 'In this one, the ceiling was not the one in your photo.',
    layout_changed: 'In this one, the walls and openings did not match your photo.',
  },
  tryingAgain: 'Trying once more',
} as const;

/** FR-6: a run whose designs were all held back. The use is named only when it came back. */
export function heldLine(run: {
  held_count?: number;
  held_reason?: GateReason;
  use_returned: boolean;
}): string {
  const used = run.use_returned ? ` ${AI_USAGE_COPY.returned}.` : '';
  if ((run.held_count ?? 1) > 1) return `${AI_GATE_COPY.noneKept}${used}`;
  const what = AI_GATE_COPY.changed[run.held_reason ?? 'layout_changed'];
  return `This one ${what}, so we did not show it.${used} ${AI_GATE_COPY.next}`;
}

/** FR-8: the designs held back from a run that also made some. */
export const partHeldLine = (n: number) =>
  n === 1
    ? '1 option was not shown because it changed your room.'
    : `${n} options were not shown because they changed your room.`;

/** "7 of 10 designs left. More free up on 14 Jan." */
type Left = Pick<AiAllowanceEntry, 'capability' | 'limit' | 'remaining'>;
export function allowanceLine(e: Left, day: string): string {
  const [one, many] = AI_USAGE_COPY.nouns[e.capability] ?? ['use', 'uses'];
  return e.remaining > 0
    ? `${e.remaining} of ${e.limit} ${e.limit === 1 ? one : many} left. More free up on ${day}.`
    : limitLine(e, day);
}
/** None left. The window is fixed, so all of them come back on one day. */
export function limitLine(e: Pick<AiAllowanceEntry, 'capability' | 'limit'>, day: string): string {
  const [one, many] = AI_USAGE_COPY.nouns[e.capability] ?? ['use', 'uses'];
  return e.limit === 1
    ? `You have used your ${one}. It frees up on ${day}.`
    : `You have used all ${e.limit} ${many}. More free up on ${day}.`;
}

/** What one run used, in its own noun: an edit is counted apart from the designs left. */
export function usageLine(r: AiMemberUsage['runs'][number]): string {
  const [one, many] = AI_USAGE_COPY.nouns[r.capability] ?? ['use', 'uses'];
  if (r.use === 'pending') return AI_USAGE_COPY.pending;
  return r.use === 'returned'
    ? AI_USAGE_COPY.noneUsed(one)
    : AI_USAGE_COPY.used(r.uses, r.uses === 1 ? one : many);
}

/** FR-9: one sentence with one next thing to do, for each way a run can make nothing. */
export const AI_FAILURE_COPY: Record<Exclude<AiFailureKind, 'limit_reached'>, string> = {
  paused: `Tatva AI is resting for now. ${AI_PAUSED_TEXT}`,
  refused: 'This photo or request cannot be used. Ask for something else or try another photo.',
  timed_out: 'This took too long. Try again.',
  provider_down: PROVIDER_DOWN_TEXT,
  not_set_up: 'Tatva AI is not available yet.',
};

/**
 * What a stopped run says: cancelled in one line, else what went wrong with one next step, then that
 * nothing was used, only when the server says the use came back. Null keeps the screen's own words.
 */
export function runFailureLine(run: {
  error_code?: string | null;
  status: string;
  use_returned: boolean;
  held_count?: number;
  held_reason?: GateReason;
}): string | null {
  if (run.error_code === 'IMAGE_GATE_HELD') return heldLine(run);
  if (run.status === 'cancelled' || run.error_code === 'CANCELLED')
    return run.use_returned ? AI_USAGE_COPY.cancelled : null;
  const kind = aiFailureOfRun(run.error_code);
  if (!kind || kind === 'limit_reached') return null;
  // Read long after the run, when Tatva AI may well be there: said of that time, not of now.
  const said =
    kind === 'not_set_up' ? 'Tatva AI was not available then. Try again.' : AI_FAILURE_COPY[kind];
  return `${said}${run.use_returned ? ` ${AI_USAGE_COPY.returned}.` : ''}`;
}

/** The line above the button that makes a design: what it costs, what is left, when more comes. */
export function costLine(e: Left | null, day: string | null): string {
  if (!e || !day) return AI_USAGE_COPY.costGenerate;
  return e.remaining > 0
    ? `${AI_USAGE_COPY.costGenerate} ${allowanceLine(e, day)}`
    : limitLine(e, day);
}
