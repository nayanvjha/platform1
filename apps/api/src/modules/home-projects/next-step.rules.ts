import { HOME_NEXT_STEP_REASON, type HomeNextStep, type HomeNextStepId } from '@tatva/contracts';

/**
 * UX-04 FR-2: the rule table for the Home "Next step" card. It reads facts counted from the
 * project's own records and never calls a model. The first row that applies and has not been
 * hidden with "Not now" wins, so the table runs from the furthest stage back to the first.
 */
export interface NextStepFacts {
  projectId: string;
  /** The brief or the requirements are filled. */
  hasBrief: boolean;
  /** Saved ideas, uploads, products and boards on the project. */
  saves: number;
  /** A Tatva AI or Studio concept exists on the project. */
  hasConcept: boolean;
  /** Jobs with a professional that the caller, as the homeowner, has on this project. */
  jobs: number;
  /** A job that has started (active or in handover), else null. */
  startedJobId: string | null;
  /** A job with a sent quote waiting for the homeowner, else null. */
  quoteJobId: string | null;
}

/** Saves needed before the card offers a Tatva AI concept. */
export const CONCEPT_AFTER_SAVES = 5;

type Row = {
  id: HomeNextStepId;
  when: (f: NextStepFacts) => boolean;
  build: (f: NextStepFacts) => Omit<HomeNextStep, 'id' | 'reason'>;
};

const withProject = (path: string, id: string) =>
  `${path}${path.includes('?') ? '&' : '?'}project=${id}`;

export const NEXT_STEP_RULES: readonly Row[] = [
  {
    id: 'see_progress',
    when: (f) => f.startedJobId !== null,
    build: (f) => ({
      title: 'See how the work is going',
      line: 'Your professional has started. Check the latest update.',
      action: { label: 'See progress', route: `/projects/${f.startedJobId}` },
    }),
  },
  {
    id: 'compare_quotes',
    when: (f) => f.quoteJobId !== null,
    build: (f) => ({
      title: 'A quote is ready',
      line: 'Read it and compare it before you decide.',
      action: { label: 'Compare quotes', route: `/projects/${f.quoteJobId}` },
    }),
  },
  {
    id: 'find_professionals',
    when: (f) => f.hasConcept && f.jobs === 0,
    build: (f) => ({
      title: 'Find professionals for this look',
      line: 'Your concept is ready. Ask a verified designer to make it real.',
      action: {
        label: 'Find professionals',
        route: withProject('/community?segment=professionals', f.projectId),
      },
    }),
  },
  {
    id: 'create_concept',
    when: (f) => f.saves >= CONCEPT_AFTER_SAVES && !f.hasConcept,
    build: (f) => ({
      title: 'Create a Tatva AI concept',
      line: 'You have saved enough ideas. Tatva AI can turn them into a concept for your room.',
      action: { label: 'Create a concept', route: withProject('/ai', f.projectId) },
    }),
  },
  {
    id: 'find_ideas',
    when: (f) => f.hasBrief && !f.hasConcept,
    build: (f) => ({
      title: 'Find ideas for your home',
      line: 'Save the photos you like. Five or more lets Tatva AI make a concept.',
      action: { label: 'Find ideas', route: withProject('/canvas', f.projectId) },
    }),
  },
  {
    id: 'add_brief',
    when: (f) => !f.hasBrief,
    build: (f) => ({
      title: 'Add your room and budget',
      line: 'A few details help everything else fit your home.',
      action: { label: 'Add details', route: `/home-projects/${f.projectId}` },
    }),
  },
  {
    id: 'check_messages',
    when: (f) => f.jobs > 0,
    build: () => ({
      title: 'Check your messages',
      line: 'Your professional may be waiting for an answer.',
      action: { label: 'Open Inbox', route: '/messages' },
    }),
  },
];

/** The step to show, or null when every step that applies has been hidden. */
export function chooseNextStep(
  facts: NextStepFacts,
  hidden: ReadonlySet<string>,
): HomeNextStep | null {
  // A quote waiting on another job needs the homeowner's answer; the work under way does not.
  const waiting = facts.quoteJobId !== null && facts.quoteJobId !== facts.startedJobId;
  const rules = waiting
    ? [...NEXT_STEP_RULES].sort(
        (a, b) => Number(b.id === 'compare_quotes') - Number(a.id === 'compare_quotes'),
      )
    : NEXT_STEP_RULES;
  for (const row of rules) {
    if (hidden.has(row.id) || !row.when(facts)) continue;
    return { id: row.id, ...row.build(facts), reason: HOME_NEXT_STEP_REASON };
  }
  return null;
}
