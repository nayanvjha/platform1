import {
  JOURNEY_STAGE_KEYS,
  type JourneyStage,
  type JourneyStageKey,
  type JourneyStageState,
  type ProjectRole,
} from '@tatva/contracts';
import { CONCEPT_AFTER_SAVES } from './next-step.rules';

/** The jobs of one project the reader holds a seat on. */
export interface SeatFacts {
  /** Quotes that have been sent (one per job, any answer). */
  received: number;
  accepted: number;
  quoteJobId: string | null;
  /** The job that has started, or the last one closed. */
  startedJobId: string | null;
  closed: boolean;
  /** A sent quote waits for the homeowner's answer. */
  waiting: boolean;
  milestones: number;
  confirmed: number;
}

/** INT-07 FR-2: everything the stage rules read, counted from records. */
export interface JourneyFacts {
  projectId: string;
  /** Saved ideas, uploads, products and boards on the project (the next step's own count). */
  saves: number;
  boards: number;
  /** Which of the three brief essentials are answered. */
  brief: { rooms: boolean; budget: boolean; place: boolean };
  concepts: number;
  /** Designs a person has chosen. See `conceptDone`. */
  chosenConcepts: number;
  plans: number;
  planId: string | null;
  /** Rooms on the current plan, and those with no size. Null without a plan. */
  rooms: { total: number; unsized: number } | null;
  /** Null: not this reader's to see. */
  shortlist: number | null;
  enquiries: number | null;
  jobs: number;
  /** Null: the reader holds no seat on any job here, so Quote and Job are left out. */
  seat: SeatFacts | null;
  skipped: ReadonlySet<JourneyStageKey>;
}

/**
 * A concept is done when a person has chosen one. INT-02 owns the `selected` record; until it lands,
 * an approved design is the choice this code can read. Change this one function to move over.
 */
export const conceptDone = (f: Pick<JourneyFacts, 'chosenConcepts'>): boolean =>
  f.chosenConcepts > 0;

const briefAnswered = (b: JourneyFacts['brief']) =>
  [b.rooms, b.budget, b.place].filter(Boolean).length;

const DONE: Record<JourneyStageKey, (f: JourneyFacts) => boolean> = {
  ideas: (f) => f.saves >= CONCEPT_AFTER_SAVES,
  brief: (f) => briefAnswered(f.brief) === 3,
  concept: conceptDone,
  plan: (f) => f.rooms !== null && f.rooms.total > 0 && f.rooms.unsized === 0,
  professional: (f) => f.jobs > 0 || (f.enquiries ?? 0) > 0,
  quote: (f) => (f.seat?.accepted ?? 0) > 0,
  job: (f) => f.seat?.closed === true,
};

const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

const COUNTS: Record<JourneyStageKey, (f: JourneyFacts) => string[]> = {
  ideas: (f) => [
    ...(f.saves > 0 ? [many(f.saves, 'saved idea')] : []),
    ...(f.boards > 0 ? [many(f.boards, 'board')] : []),
  ],
  brief: (f) => [`${Math.round((briefAnswered(f.brief) / 3) * 100)}% complete`],
  concept: (f) => [
    ...(f.concepts > 0 ? [many(f.concepts, 'concept')] : []),
    ...(f.chosenConcepts > 0 ? [`${f.chosenConcepts} chosen`] : []),
  ],
  plan: (f) => [
    ...(f.plans > 0 ? [many(f.plans, 'plan')] : []),
    ...(f.rooms && f.rooms.unsized > 0
      ? [`${many(f.rooms.unsized, 'room')} with no size yet`]
      : []),
  ],
  professional: (f) => [
    ...(f.shortlist ? [`${f.shortlist} shortlisted`] : []),
    ...(f.enquiries ? [many(f.enquiries, 'enquiry', 'enquiries')] : []),
    ...(f.jobs > 0 ? [many(f.jobs, 'job')] : []),
  ],
  quote: (f) => [
    ...(f.seat!.received > 0 ? [`${f.seat!.received} received`] : []),
    ...(f.seat!.accepted > 0 ? [`${f.seat!.accepted} accepted`] : []),
  ],
  job: (f) =>
    f.seat!.milestones > 0
      ? [
          `${f.seat!.confirmed} of ${f.seat!.milestones} ${
            f.seat!.milestones === 1 ? 'milestone' : 'milestones'
          } confirmed`,
        ]
      : [],
};

const LINK: Record<JourneyStageKey, (f: JourneyFacts) => JourneyStage['link']> = {
  ideas: () => ({ kind: 'ideas', id: null }),
  brief: () => ({ kind: 'brief', id: null }),
  concept: () => ({ kind: 'concepts', id: null }),
  plan: (f) => (f.planId ? { kind: 'plan', id: f.planId } : { kind: 'plans', id: null }),
  professional: () => ({ kind: 'professionals', id: null }),
  quote: (f) => (f.seat?.quoteJobId ? { kind: 'quote', id: f.seat.quoteJobId } : null),
  job: (f) => (f.seat?.startedJobId ? { kind: 'job', id: f.seat.startedJobId } : null),
};

/**
 * The stages one reader sees. A stage is done only when its record test passes. One stage is
 * current: the job while work runs, the quote while one waits for an answer, else the first stage
 * neither done nor marked "Not needed" (the order the next step card's rule table follows too).
 */
export function journeyStages(f: JourneyFacts, role: ProjectRole): JourneyStage[] {
  const keys = JOURNEY_STAGE_KEYS.filter((k) => {
    if (k === 'quote' || k === 'job') return f.seat !== null;
    // FR-7: a professional sees their own quote and job; no ideas, brief, plan or shortlist.
    return role !== 'professional';
  });
  const done = new Map(keys.map((k) => [k, DONE[k](f)]));
  const open = (k: JourneyStageKey) => done.get(k) === false && !f.skipped.has(k);
  const running = f.seat !== null && f.seat.startedJobId !== null && open('job');
  const current = running ? 'job' : f.seat?.waiting && open('quote') ? 'quote' : keys.find(open);
  const linked = role === 'owner' || role === 'editor' || role === 'professional';
  return keys.map((key) => {
    const state: JourneyStageState = done.get(key)
      ? 'done'
      : f.skipped.has(key)
        ? 'skipped'
        : key === current
          ? 'current'
          : 'todo';
    return { key, state, counts: COUNTS[key](f), link: linked ? LINK[key](f) : null };
  });
}
