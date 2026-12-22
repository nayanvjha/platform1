import { z } from './zod';

/**
 * UX-07: the one place that says what each "project" record is called to a person. Three records
 * share the word in the code (`home_projects`, `projects`, `design_projects`) and a professional's
 * past work is a fourth (`portfolio_projects`). No table, column or API path is renamed.
 *
 * - Project: the home (`home_projects`).
 * - Job: work between a homeowner and a professional (`projects`).
 * - Room design: one room's design (`design_projects`).
 * - Portfolio work: a professional's past work (`portfolio_projects`).
 *
 * The words show only while `mvx_project_words` is on. The founder has not yet confirmed them, and
 * the Hindi has not had a native read.
 */
export const PROJECT_WORD_KINDS = ['project', 'job', 'room_design', 'portfolio_work'] as const;
export type ProjectWordKind = (typeof PROJECT_WORD_KINDS)[number];

export interface ProjectWord {
  singular: string;
  plural: string;
  help: string;
}

export const PROJECT_WORDS: Record<ProjectWordKind, Record<'en' | 'hi', ProjectWord>> = {
  project: {
    en: {
      singular: 'Project',
      plural: 'Projects',
      help: 'Your home, with its rooms, ideas, people and jobs.',
    },
    hi: {
      singular: 'प्रोजेक्ट',
      plural: 'प्रोजेक्ट',
      help: 'आपका घर: उसके कमरे, आइडिया, लोग और काम।',
    },
  },
  job: {
    en: {
      singular: 'Job',
      plural: 'Jobs',
      help: 'Work between a homeowner and one professional.',
    },
    hi: {
      singular: 'काम',
      plural: 'काम',
      help: 'घर के मालिक और एक प्रोफ़ेशनल के बीच का काम।',
    },
  },
  room_design: {
    en: {
      singular: 'Room design',
      plural: 'Room designs',
      help: 'The design of one room, with its versions.',
    },
    hi: {
      singular: 'कमरे का डिज़ाइन',
      plural: 'कमरों के डिज़ाइन',
      help: 'एक कमरे का डिज़ाइन और उसके सभी रूप।',
    },
  },
  portfolio_work: {
    en: {
      singular: 'Portfolio work',
      plural: 'Portfolio work',
      help: 'Past work a professional shows on their profile.',
    },
    hi: {
      singular: 'पोर्टफ़ोलियो का काम',
      plural: 'पोर्टफ़ोलियो का काम',
      help: 'प्रोफ़ेशनल का पिछला काम, जो उनकी प्रोफ़ाइल पर दिखता है।',
    },
  },
};

/** The word for a record. Any locale other than Hindi reads English. */
export const projectWord = (kind: ProjectWordKind, locale: string = 'en'): ProjectWord =>
  PROJECT_WORDS[kind][locale === 'hi' ? 'hi' : 'en'];

/** "Job with Asha Interiors"; plain "Job" when the professional has no name to show. */
export function jobTitle(professionalName: string | null | undefined, locale = 'en'): string {
  const word = projectWord('job', locale).singular;
  const name = professionalName?.trim();
  if (!name) return word;
  return locale === 'hi' ? `${name} के साथ ${word}` : `${word} with ${name}`;
}

/** What a bare id in an old link can turn out to be. A room design has its own links. */
export const RESOLVED_PROJECT_KINDS = ['project', 'job', 'portfolio_work'] as const;
export const ResolvedProjectKind = z.enum(RESOLVED_PROJECT_KINDS);
export type ResolvedProjectKind = z.infer<typeof ResolvedProjectKind>;

/**
 * `GET /resolve/project/{id}`: which record an id is, for this member. An id that is nothing the
 * member may open answers 404, the same for a stranger's project as for an id that never existed.
 */
export const ResolvedProject = z
  .object({
    kind: ResolvedProjectKind,
    id: z.uuid(),
    /** For a job: its Project, only when the member may view that Project. Null otherwise. */
    project_id: z.uuid().nullable(),
    /** The web path. Null for a job whose Project the member cannot view or that has none. */
    href_hint: z.string().nullable(),
  })
  .strict();
export type ResolvedProject = z.infer<typeof ResolvedProject>;
