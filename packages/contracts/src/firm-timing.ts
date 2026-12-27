import { z } from './zod';

/**
 * How long a task took, for the time and money test. A person taps when they start, change
 * what they do, stop and finish; every tap is an event and every time is worked out from them here.
 * Nothing in it is typed text: no client, no price, no remark. The words are those of the test
 * workbook, so a row can be pasted into its sheet "Timed runs".
 */
const uuid = z.uuid();
const at = z.iso.datetime({ offset: true });

/** A: as the firm works today. B: Tatva as it is. C: the new software. P: prepared by Tatva people. */
export const TimingMethod = z.enum(['A', 'B', 'C', 'P']);
export type TimingMethod = z.infer<typeof TimingMethod>;
export const TimingTask = z.enum([
  'quotation',
  'change',
  'brief',
  'find_differences',
  'cut_list',
  'setup',
  'practice',
]);
export type TimingTask = z.infer<typeof TimingTask>;
/** The six columns of hours in the workbook, in its order. */
export const TimingActivity = z.enum([
  'work',
  'blocked',
  'check',
  'owner_review',
  'retry',
  'by_hand',
]);
export type TimingActivity = z.infer<typeof TimingActivity>;
/** Whose time it is. Software has none: a person's help is never counted as the software's work. */
export const TimingBy = z.enum(['firm', 'customer', 'tatva']);
export type TimingBy = z.infer<typeof TimingBy>;
export const TimingMistake = z.enum(['size', 'quantity', 'price', 'missed', 'extra', 'other']);
export type TimingMistake = z.infer<typeof TimingMistake>;
export const TimingResult = z.enum(['first_time', 'after_correction', 'failed']);
export type TimingResult = z.infer<typeof TimingResult>;
export const TimingAmendReason = z.enum([
  'forgot_to_start',
  'forgot_to_stop',
  'wrong_choice',
  'other_work',
]);
export type TimingAmendReason = z.infer<typeof TimingAmendReason>;

const doing = { activity: TimingActivity, by: TimingBy };
/** Any tap but the first. */
export const TimingAct = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('switch'), ...doing }).strict(),
  z.object({ kind: z.literal('pause') }).strict(),
  z.object({ kind: z.literal('resume'), ...doing }).strict(),
  /** "Still working": says that the time since the last tap was work. */
  z.object({ kind: z.literal('still') }).strict(),
  z.object({ kind: z.literal('mistake'), reason: TimingMistake }).strict(),
  z
    .object({
      kind: z.literal('finish'),
      result: TimingResult,
      not_known: z.number().int().min(0).max(999),
    })
    .strict(),
  /** After the end: the right minutes for one kind of work of one side. The measured ones stay. */
  z
    .object({
      kind: z.literal('amend'),
      ...doing,
      minutes: z.number().int().min(0).max(6000),
      reason: TimingAmendReason,
    })
    .strict(),
  /** A named person says the times are right. A later correction asks for it again. */
  z.object({ kind: z.literal('confirm') }).strict(),
]);
export type TimingAct = z.infer<typeof TimingAct>;

/**
 * `ago_ms`: how long before sending it the tap was made, by a clock that does not jump when the time
 * of day is changed. Null when the page cannot say, for example after it was closed without a
 * connection: the time round that tap is then unknown.
 */
const tap = { id: uuid, ago_ms: z.number().int().min(0).max(86_400_000).nullable() };
export const FirmTimingStart = z
  .object({
    id: uuid,
    /** The job's number in the test workbook, for example J03. */
    job_code: z.string().regex(/^J\d{2}$/),
    method: TimingMethod,
    task: TimingTask,
    first: z.object({ ...tap, ...doing }).strict(),
  })
  .strict();
export type FirmTimingStart = z.infer<typeof FirmTimingStart>;
export const FirmTimingTap = z.object({ ...tap, act: TimingAct }).strict();
export type FirmTimingTap = z.infer<typeof FirmTimingTap>;
export const FirmTimingTaps = z.object({ taps: z.array(FirmTimingTap).min(1).max(50) }).strict();
export type FirmTimingTaps = z.infer<typeof FirmTimingTaps>;

/** An event as it is kept. */
export const TimingEvent = z
  .object({
    at: at.nullable(),
    act: z.union([z.object({ kind: z.literal('start'), ...doing }).strict(), TimingAct]),
  })
  .strict();
export type TimingEvent = z.infer<typeof TimingEvent>;

export const TimingCell = z
  .object({ ...doing, measured_ms: z.number().int(), ms: z.number().int() })
  .strict();
export type TimingCell = z.infer<typeof TimingCell>;

export const TimingSummary = z
  .object({
    state: z.enum(['running', 'paused', 'finished']),
    now: z.object(doing).strict().nullable(),
    cells: z.array(TimingCell),
    total_ms: z.number().int(),
    /** A break somebody said they took, and time nobody can answer for. Neither is in the total. */
    break_ms: z.number().int(),
    unknown_ms: z.number().int(),
    mistakes: z.array(z.object({ reason: TimingMistake, times: z.number().int() }).strict()),
    amended: z.array(TimingAmendReason),
    result: TimingResult.nullable(),
    not_known: z.number().int(),
    confirmed: z.boolean(),
  })
  .strict();
export type TimingSummary = z.infer<typeof TimingSummary>;

export const FirmTiming = z
  .object({
    id: uuid,
    job_code: z.string(),
    method: TimingMethod,
    task: TimingTask,
    /** The first name of who started it; null once they have left. */
    started_by: z.string().nullable(),
    started_at: at.nullable(),
    /** The last tap with a known time, so the page can count on from it. */
    last_at: at.nullable(),
    /** The server's clock now; the page never uses its own. */
    now: at,
    confirmed_by: z.string().nullable(),
    summary: TimingSummary,
  })
  .strict();
export type FirmTiming = z.infer<typeof FirmTiming>;
export const FirmTimingList = z
  .object({
    /** Whether an owner allows timing now; without it nothing can be added. */
    allowed: z.boolean(),
    data: z.array(FirmTiming),
  })
  .strict();
export type FirmTimingList = z.infer<typeof FirmTimingList>;

const cell = z.union([z.string(), z.number(), z.null()]);
/** The raw rows for a private copy of the test workbook. */
export const FirmTimingExport = z
  .object({
    sheets: z.array(z.object({ name: z.string(), rows: z.array(z.array(cell)) }).strict()),
  })
  .strict();
export type FirmTimingExport = z.infer<typeof FirmTimingExport>;

/** The page asks after this long without a tap whether the person is still at it. */
export const TIMING_ASK_MS = 30 * 60_000;
/** With no answer by now, the whole stretch is unknown. */
export const TIMING_LIMIT_MS = 45 * 60_000;

/** Null when the tap fits, else why not. */
export function timingRefusal(events: readonly TimingEvent[], act: TimingAct): string | null {
  const { state } = timingSummary(events);
  const after = act.kind === 'amend' || act.kind === 'confirm';
  if (after !== (state === 'finished')) return after ? 'timing_running' : 'timing_finished';
  if (act.kind === 'resume') return state === 'paused' ? null : 'timing_state';
  if (act.kind === 'switch' || act.kind === 'pause' || act.kind === 'still')
    return state === 'running' ? null : 'timing_state';
  return null;
}

/**
 * Every time there is, from the taps alone. A stretch between two taps is work of the kind that was
 * chosen, a break, or unknown: unknown when either tap has no time, or when it is longer than
 * `TIMING_LIMIT_MS` and the person did not say they were still at it.
 */
export function timingSummary(events: readonly TimingEvent[]): TimingSummary {
  const measured = new Map<string, number>();
  const amended = new Map<string, number>();
  const mistakes = new Map<TimingMistake, number>();
  const reasons: TimingAmendReason[] = [];
  let state: TimingSummary['state'] = 'running';
  let now: TimingSummary['now'] = null;
  let break_ms = 0;
  let unknown_ms = 0;
  let result: TimingResult | null = null;
  let not_known = 0;
  let confirmed = false;
  /** The last tap that has a time, and whether one without came after it. */
  let from: number | null = null;
  let lost = false;
  const key = (c: { activity: TimingActivity; by: TimingBy }) => `${c.activity} ${c.by}`;
  for (const { at: when, act } of events) {
    if (state !== 'finished') {
      if (when === null) lost = true;
      else {
        const t = Date.parse(when);
        const gap = from === null ? 0 : Math.max(0, t - from);
        if (lost) unknown_ms += gap;
        else if (state === 'paused') break_ms += gap;
        else if (now) {
          if (gap > TIMING_LIMIT_MS && act.kind !== 'still') unknown_ms += gap;
          else measured.set(key(now), (measured.get(key(now)) ?? 0) + gap);
        }
        from = t;
        lost = false;
      }
    }
    switch (act.kind) {
      case 'start':
      case 'resume':
      case 'switch':
        state = 'running';
        now = { activity: act.activity, by: act.by };
        break;
      case 'pause':
        state = 'paused';
        break;
      case 'mistake':
        mistakes.set(act.reason, (mistakes.get(act.reason) ?? 0) + 1);
        break;
      case 'finish':
        state = 'finished';
        now = null;
        ({ result, not_known } = act);
        break;
      case 'amend':
        amended.set(key(act), act.minutes * 60_000);
        if (!reasons.includes(act.reason)) reasons.push(act.reason);
        confirmed = false;
        break;
      case 'confirm':
        confirmed = true;
        break;
      case 'still':
        break;
    }
  }
  const cells = TimingActivity.options.flatMap((activity) =>
    TimingBy.options.flatMap((by) => {
      const k = key({ activity, by });
      const m = measured.get(k);
      const a = amended.get(k);
      return m === undefined && a === undefined
        ? []
        : [{ activity, by, measured_ms: m ?? 0, ms: a ?? m ?? 0 }];
    }),
  );
  return {
    state,
    now,
    cells,
    total_ms: cells.reduce((s, c) => s + c.ms, 0),
    break_ms,
    unknown_ms,
    mistakes: TimingMistake.options.flatMap((reason) =>
      mistakes.has(reason) ? [{ reason, times: mistakes.get(reason)! }] : [],
    ),
    amended: reasons,
    result,
    not_known,
    confirmed,
  };
}

/** Hours to four places (a third of a second), as the workbook takes them. */
export const timingHours = (ms: number) => Math.round(ms / 360) / 10_000;

export const TIMING_WORDS = Object.freeze({
  title: 'Time a task',
  open: 'Time a task on this job',
  method: {
    A: 'A: the way we work today',
    B: 'B: Tatva as it is today',
    C: 'C: the new Tatva software',
    P: 'P: prepared by Tatva people',
  } satisfies Record<TimingMethod, string>,
  /** As in the workbook's lists. */
  task: {
    quotation: 'Quotation',
    change: 'Change',
    brief: 'Brief',
    find_differences: 'Find differences',
    cut_list: 'Cut list',
    setup: 'Setup',
    practice: 'Practice',
  } satisfies Record<TimingTask, string>,
  activity: {
    work: 'Doing the work',
    blocked: 'Blocked, waiting',
    check: 'Checking and correcting',
    owner_review: 'Owner review',
    retry: 'Trying again after a failure',
    by_hand: 'Doing it again by hand',
  } satisfies Record<TimingActivity, string>,
  by: {
    firm: 'Our firm',
    customer: 'The customer',
    tatva: 'A person from Tatva',
  } satisfies Record<TimingBy, string>,
  mistake: {
    size: 'Wrong size',
    quantity: 'Wrong quantity',
    price: 'Wrong price',
    missed: 'Something was missed',
    extra: 'Something that does not belong',
    other: 'Something else',
  } satisfies Record<TimingMistake, string>,
  result: {
    first_time: 'Accepted first time',
    after_correction: 'Accepted after correction',
    failed: 'Failed',
  } satisfies Record<TimingResult, string>,
  reason: {
    forgot_to_start: 'Forgot to start the timer',
    forgot_to_stop: 'Forgot to stop the timer',
    wrong_choice: 'The wrong kind of work was chosen',
    other_work: 'Other work was done in between',
  } satisfies Record<TimingAmendReason, string>,
});
