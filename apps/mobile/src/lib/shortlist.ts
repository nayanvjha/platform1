import { PROFESSIONAL_RATE_BASIS_LABEL } from '@tatva/core';
import {
  ShortlistCompare,
  ShortlistFaces,
  ShortlistList,
  SHORTLIST_COMPARE_MAX,
  SHORTLIST_COMPARE_MIN,
  type ShortlistCompareColumn,
} from '@tatva/contracts';
import { repliesIn } from '@/components/discovery/copy';
import { api } from '@/lib/api';
import { NoContent } from '@/lib/auth';
import { featureOn, type Features } from '@/lib/features';
import { BUDGET_BANDS, LANGUAGES } from '@/lib/pro-registration';
import { inr } from '@/lib/project-record';
import { catalogued, t } from './t';

/**
 * HZ-08 on the phone: a project's shortlist of professionals and a facts-only compare, behind
 * `mvx_shortlist`. The server decides who is available and what each fact is; the phone only
 * shows it, in words, with no score and no winner (P3, P8).
 */
export const shortlistOn = (f: Features) => featureOn(f, 'mvx_shortlist');

const enc = encodeURIComponent;
export const shortlistApi = {
  list: (projectId: string) =>
    api.request(`/home-projects/${enc(projectId)}/shortlist`, { schema: ShortlistList }),
  put: (projectId: string, professionalId: string, note?: string | null) =>
    api.request(`/home-projects/${enc(projectId)}/shortlist/${enc(professionalId)}`, {
      method: 'PUT',
      body: note === undefined ? {} : { note },
      schema: ShortlistList,
    }),
  remove: (projectId: string, professionalId: string) =>
    api.request(`/home-projects/${enc(projectId)}/shortlist/${enc(professionalId)}`, {
      method: 'DELETE',
      schema: NoContent,
    }),
  /** The photos and ratings beside the list; '' for the saved list. */
  faces: (projectId: string) =>
    projectId
      ? api.request(`/home-projects/${enc(projectId)}/shortlist/faces`, { schema: ShortlistFaces })
      : api.request('/me/saved-professionals/faces', { schema: ShortlistFaces }),
  saved: () => api.request('/me/saved-professionals', { schema: ShortlistList }),
  save: (professionalId: string) =>
    api.request(`/me/saved-professionals/${enc(professionalId)}`, {
      method: 'PUT',
      body: {},
      schema: ShortlistList,
    }),
  unsave: (professionalId: string) =>
    api.request(`/me/saved-professionals/${enc(professionalId)}`, {
      method: 'DELETE',
      schema: NoContent,
    }),
  compare: (projectId: string, ids: string[]) =>
    api.request(
      `/home-projects/${enc(projectId)}/shortlist/compare?ids=${ids.map(enc).join(',')}`,
      {
        schema: ShortlistCompare,
      },
    ),
};

export const SHORTLIST_COPY = {
  get title() {
    return t('journey.shortlist.title');
  },
  add: 'Add to shortlist',
  added: 'On your shortlist',
  addedTo: (project: string) => `Added to the shortlist for ${project}`,
  count: (n: number) => (n === 1 ? '1 professional' : `${n} professionals`),
  signIn: 'Sign in to keep a shortlist',
  viewList: 'View shortlist',
  view: 'View',
  undo: 'Undo',
  get removed() {
    return t('journey.compare.removed');
  },
  full: 'Remove one to add another',
  noProject: 'Saved. Start a project to build a shortlist.',
  savedTitle: 'Saved professionals',
  savedMoves:
    'Saved professionals move into your next project. People you invite to it can see them; only those who can edit it see the notes.',
  savedEmpty:
    'Nobody saved outside a project. People you shortlist for a project are on that project.',
  byProject: 'Shortlisted for a project',
  addSaved: 'Add to this shortlist',
  savedRemoved: 'Removed from saved',
  undoAdd: 'Added. Undo',
  get empty() {
    return t('journey.shortlist.empty');
  },
  get unavailable() {
    return t('journey.compare.unavailable');
  },
  compare: (n: number) => `Compare ${n}`,
  pickToCompare: `Tick two or three to compare`,
  get remove() {
    return t('journey.compare.remove');
  },
  note: 'Your note',
  noteHint: 'Only people who can edit this project see it. Up to 200 characters.',
  saveNote: 'Save note',
  addNote: 'Add a note',
  get noNote() {
    return t('journey.compare.no_note');
  },
  viewOnly: 'You can see this shortlist. Only people who can edit the project change it.',
  get offline() {
    return t('journey.compare.offline');
  },
  get same() {
    return t('journey.compare.same');
  },
  get noWinner() {
    return t('journey.compare.no_winner');
  },
  get consult() {
    return t('journey.compare.consult');
  },
  get openProfile() {
    return t('journey.compare.open_profile');
  },
  rows: catalogued({
    trade: 'journey.compare.trade',
    areas: 'journey.compare.areas',
    budget: 'journey.compare.budget',
    languages: 'journey.compare.languages',
    experience: 'journey.compare.experience',
    reply: 'journey.compare.reply',
    checked: 'journey.compare.checked',
    projects: 'journey.compare.projects',
    price: 'journey.compare.price',
    rating: 'journey.compare.rating',
    done: 'journey.compare.done',
    note: 'journey.compare.note',
  }),
  get notStated() {
    return t('journey.compare.not_stated');
  },
  get noReviews() {
    return t('journey.compare.no_reviews');
  },
  get noneYet() {
    return t('journey.compare.none_yet');
  },
  get nothingChecked() {
    return t('journey.compare.nothing_checked');
  },
} as const;

const BAND = new Map<string, string>(BUDGET_BANDS.map((b) => [b.id, b.label]));
const LANG = new Map<string, string>(LANGUAGES.map((l) => [l.id, l.label]));

/** Whole-list wording: "Hindi, English". Order is the professional's own. */
const words = (items: string[]) => (items.length > 0 ? items.join(', ') : SHORTLIST_COPY.notStated);

export interface CompareRow {
  key: string;
  label: string;
  /** One value per column, in column order. */
  values: string[];
  /** Every column says the same (and every column is available): collapses under "Same for all". */
  same: boolean;
}

function priceWords(c: ShortlistCompareColumn): string {
  if (c.price_from_paise === null) return SHORTLIST_COPY.notStated;
  const basis = c.price_basis
    ? PROFESSIONAL_RATE_BASIS_LABEL[c.price_basis as keyof typeof PROFESSIONAL_RATE_BASIS_LABEL]
    : undefined;
  return `${inr(c.price_from_paise)}${basis ? ` ${basis.toLowerCase()}` : ''}`;
}

/** The facts of one column as the words each row shows. A column that is gone shows dashes. */
function valuesOf(c: ShortlistCompareColumn) {
  if (!c.available) {
    const gone = SHORTLIST_COPY.unavailable;
    return {
      trade: gone,
      areas: gone,
      budget: gone,
      languages: gone,
      experience: gone,
      reply: gone,
      checked: gone,
      projects: gone,
      price: gone,
      rating: gone,
      done: gone,
      note: c.note ?? SHORTLIST_COPY.noNote,
    } satisfies Record<keyof typeof SHORTLIST_COPY.rows, string>;
  }
  const reply = repliesIn(c.first_reply_median_s);
  return {
    trade: c.trade ?? SHORTLIST_COPY.notStated,
    areas: words(c.areas),
    budget: words(c.budget_bands.map((b) => BAND.get(b) ?? b)),
    languages: words(c.languages.map((l) => LANG.get(l) ?? l)),
    experience:
      c.years_experience === null
        ? SHORTLIST_COPY.notStated
        : c.years_experience === 1
          ? t('journey.compare.year_one')
          : t('journey.compare.year_many', { n: c.years_experience }),
    reply: reply ?? SHORTLIST_COPY.notStated,
    checked:
      c.verified_claims.length > 0 ? c.verified_claims.join(', ') : SHORTLIST_COPY.nothingChecked,
    projects: String(c.published_projects),
    price: priceWords(c),
    rating: !c.review_count
      ? SHORTLIST_COPY.noReviews
      : c.rating_avg === null
        ? t(`journey.compare.unrated_${c.review_count === 1 ? 'one' : 'many'}`, {
            n: c.review_count,
          })
        : t(`journey.compare.rated_${c.review_count === 1 ? 'one' : 'many'}`, {
            rating: c.rating_avg.toFixed(1),
            n: c.review_count,
          }),
    done: c.completed_jobs > 0 ? String(c.completed_jobs) : SHORTLIST_COPY.noneYet,
    note: c.note ?? SHORTLIST_COPY.noNote,
  } satisfies Record<keyof typeof SHORTLIST_COPY.rows, string>;
}

/**
 * The compare table as rows of words (FR-4, FR-5). A difference is read from the words, never from
 * colour. Rows where every column is available and says the same are marked `same` so the screen
 * can fold them under "Same for all". The note row is always shown: it is the member's own.
 */
export function compareRows(columns: ShortlistCompareColumn[]): CompareRow[] {
  const per = columns.map(valuesOf);
  const allAvailable = columns.every((c) => c.available);
  // No rating row while reviews are off (the server sends no count).
  const rated = columns.some((c) => c.review_count !== null);
  const keys = (Object.keys(SHORTLIST_COPY.rows) as (keyof typeof SHORTLIST_COPY.rows)[]).filter(
    (k) => k !== 'rating' || rated,
  );
  return keys.map((key) => {
    const values = per.map((v) => v[key]);
    return {
      key,
      label: SHORTLIST_COPY.rows[key],
      values,
      same: key !== 'note' && allAvailable && new Set(values).size === 1,
    };
  });
}

/** Whether the compare button shows, and how many are ticked. Two or three only. */
export const canCompare = (ticked: number) =>
  ticked >= SHORTLIST_COMPARE_MIN && ticked <= SHORTLIST_COMPARE_MAX;
export const MAX_TICKED = SHORTLIST_COMPARE_MAX;
