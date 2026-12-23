import { z } from './zod';

/**
 * UX-07: the one place that says what each "project" record is called to a person. Three records
 * share the word in the code (`home_projects`, `projects`, `design_projects`) and a professional's
 * past work is a fourth (`portfolio_projects`). No table, column or API path is renamed.
 *
 * - Project: the homeowner's overall architecture or interior project (`home_projects`).
 * - Job: an assigned professional engagement or work responsibility (`projects`).
 * - Room design: a room-specific design, concept or Tatva AI redesign (`design_projects`).
 * - Portfolio work: a professional's showcase of previous or completed work (`portfolio_projects`).
 *
 * The founder confirmed the four words and their meanings on 22 Dec 2026. They show only while
 * `mvx_project_words` is on. The Hindi has not had a native read.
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
      help: 'Your overall architecture or interior project for your home.',
    },
    hi: {
      singular: 'प्रोजेक्ट',
      plural: 'प्रोजेक्ट',
      help: 'आपके घर का पूरा आर्किटेक्चर या इंटीरियर प्रोजेक्ट।',
    },
  },
  job: {
    en: {
      singular: 'Job',
      plural: 'Jobs',
      help: 'Work assigned to a professional, with what they are responsible for.',
    },
    hi: {
      singular: 'काम',
      plural: 'काम',
      help: 'किसी प्रोफ़ेशनल को सौंपा गया काम और उसकी ज़िम्मेदारी।',
    },
  },
  room_design: {
    en: {
      singular: 'Room design',
      plural: 'Room designs',
      help: 'A design, concept or Tatva AI redesign for one room.',
    },
    hi: {
      singular: 'कमरे का डिज़ाइन',
      plural: 'कमरों के डिज़ाइन',
      help: 'एक कमरे का डिज़ाइन, कॉन्सेप्ट या Tatva AI से नया डिज़ाइन।',
    },
  },
  portfolio_work: {
    en: {
      singular: 'Portfolio work',
      plural: 'Portfolio work',
      help: 'Previous or completed work a professional shows on their profile.',
    },
    hi: {
      singular: 'पोर्टफ़ोलियो का काम',
      plural: 'पोर्टफ़ोलियो का काम',
      help: 'प्रोफ़ेशनल का पिछला या पूरा हुआ काम, जो उनकी प्रोफ़ाइल पर दिखता है।',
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
