import {
  SHORTLIST_COMPARE_MAX,
  SHORTLIST_COMPARE_MIN,
  type ShortlistCompareColumn,
} from '@tatva/contracts';
import { BUDGET_BANDS, LANGUAGES } from '@/lib/pro-registration';

/**
 * HZ-08 on the web: the words and the compare rows of a project's shortlist (the phone's, as
 * words). Facts only: no score, no rank, no winner (P3, P8). A difference is read from the words,
 * never from colour.
 */
export const SHORTLIST_COPY = {
  title: 'Shortlist',
  intro: 'Professionals you are considering for this project. People on the project see this list.',
  empty: 'Nothing shortlisted yet. Add professionals from search or a profile.',
  unavailable: 'No longer available',
  compare: (n: number) => `Compare ${n}`,
  pickToCompare: 'Tick two or three to compare',
  remove: 'Remove',
  note: 'Your note',
  noteHint: 'Only people on this project see it. Up to 200 characters.',
  saveNote: 'Save note',
  viewOnly: 'You can see this shortlist. Only people who can edit the project change it.',
  same: 'Same for all',
  noWinner: 'Tatva shows facts side by side. It does not pick a winner for you.',
  notAvailable: 'The shortlist is not open yet.',
  loadFailed: "The shortlist didn't load. Try again.",
  compareFailed: "The comparison didn't load. Try again.",
  back: 'Back to the shortlist',
  rows: {
    trade: 'Trade',
    areas: 'Areas served',
    budget: 'Budgets they take on',
    languages: 'Languages',
    experience: 'Experience',
    reply: 'Usually replies',
    checked: 'Checked by Tatva',
    projects: 'Published projects',
    note: 'Your note',
  },
  notStated: 'Not stated',
  nothingChecked: 'Nothing checked yet',
} as const;

const BAND = new Map<string, string>(BUDGET_BANDS.map((b) => [b.id, b.label]));
const LANG = new Map<string, string>(LANGUAGES.map((l) => [l.id, l.label]));

export function repliesIn(seconds: number | null): string | null {
  if (seconds === null) return null;
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `Usually replies in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `Usually replies in ${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  const days = Math.round(hours / 24);
  return `Usually replies in ${days} ${days === 1 ? 'day' : 'days'}`;
}

const words = (items: string[]) => (items.length > 0 ? items.join(', ') : SHORTLIST_COPY.notStated);
type RowKey = keyof typeof SHORTLIST_COPY.rows;

function valuesOf(c: ShortlistCompareColumn): Record<RowKey, string> {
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
      note: c.note ?? SHORTLIST_COPY.notStated,
    };
  }
  return {
    trade: c.trade ?? SHORTLIST_COPY.notStated,
    areas: words(c.areas),
    budget: words(c.budget_bands.map((b) => BAND.get(b) ?? b)),
    languages: words(c.languages.map((l) => LANG.get(l) ?? l)),
    experience:
      c.years_experience === null
        ? SHORTLIST_COPY.notStated
        : c.years_experience === 1
          ? '1 year'
          : `${c.years_experience} years`,
    reply: repliesIn(c.first_reply_median_s) ?? SHORTLIST_COPY.notStated,
    checked:
      c.verified_claims.length > 0 ? c.verified_claims.join(', ') : SHORTLIST_COPY.nothingChecked,
    projects: String(c.published_projects),
    note: c.note ?? SHORTLIST_COPY.notStated,
  };
}

export interface CompareRow {
  key: RowKey;
  label: string;
  values: string[];
  /** Every column is available and says the same: folded under "Same for all". */
  same: boolean;
}

export function compareRows(columns: ShortlistCompareColumn[]): CompareRow[] {
  const per = columns.map(valuesOf);
  const allAvailable = columns.every((c) => c.available);
  return (Object.keys(SHORTLIST_COPY.rows) as RowKey[]).map((key) => {
    const values = per.map((v) => v[key]);
    return {
      key,
      label: SHORTLIST_COPY.rows[key],
      values,
      same: key !== 'note' && allAvailable && new Set(values).size === 1,
    };
  });
}

export const canCompare = (ticked: number) =>
  ticked >= SHORTLIST_COMPARE_MIN && ticked <= SHORTLIST_COMPARE_MAX;
export const MAX_TICKED = SHORTLIST_COMPARE_MAX;
