import {
  HomeProjectDetail,
  type HomeRequirements,
  type PlanBrief,
  type PlanExtra,
  type RequirementField,
  type RequirementPatch,
} from '@tatva/contracts';
import {
  applyRequirementPatch,
  briefFromRequirements,
  emptyRequirements,
  requirementsFromBrief,
} from '@tatva/design';
import { api } from './api';

/**
 * A home project's brief on the phone (designs 029, 030): what the person asked for, one answer at
 * a time. The engine owns the rules (`applyRequirementPatch`); this file only names the answers the
 * phone offers and saves them through `PATCH /home-projects/{id}` (the owner only, server checked).
 */

/** The answers the sheet can change, in the order the list offers them. */
export const BRIEF_FIELDS = [
  'bedrooms',
  'bathrooms',
  'kitchen',
  'extras',
  'parking_cars',
  'floors',
  'elder_bedroom_ground',
  'wishes',
  'budget',
] as const;
export type BriefField = (typeof BRIEF_FIELDS)[number];

/** The answer behind a requirement row's key (`bedrooms`, `extra:pooja`, `wish:…`), if any. */
export function fieldOfRow(key: string): BriefField | null {
  if (key.startsWith('extra:')) return 'extras';
  if (key.startsWith('wish:')) return 'wishes';
  return (BRIEF_FIELDS as readonly string[]).includes(key) ? (key as BriefField) : null;
}

/** What the person told the plan form, kept as their own answers (never "Filled in by Tatva"). */
export function answersFromForm(brief: PlanBrief): HomeRequirements {
  const req = requirementsFromBrief(brief);
  const said = 'Your plan details';
  const sources = Object.fromEntries(
    Object.keys(req.sources).map((f) => [f, { kind: 'answered' as const, quote: said }]),
  );
  return { ...req, sources };
}

/** The same home described by the brief and the requirements, so the web and the phone agree. */
const bothOf = (req: HomeRequirements, brief: PlanBrief | null) => {
  if (!brief) return { requirements: req };
  const next = briefFromRequirements(req, brief);
  return next.ok ? { requirements: req, brief: next.brief } : { requirements: req };
};

/** `clash`: the answer cannot stand beside another one (more attached baths than baths, say). */
export class BriefClash extends Error {}

const path = (id: string) => `/home-projects/${encodeURIComponent(id)}`;

export const briefApi = {
  get: (id: string) => api.request(path(id), { schema: HomeProjectDetail, screenId: 'EC-J-06' }),

  /** Changes one answer. Read again first, so an answer given elsewhere meanwhile is kept. */
  answer: async (
    id: string,
    field: RequirementField,
    value: Omit<RequirementPatch, 'quotes'>,
    quote: string,
  ): Promise<HomeProjectDetail> => {
    const now = await briefApi.get(id);
    const before =
      now.requirements ?? (now.brief ? answersFromForm(now.brief) : emptyRequirements());
    const r = applyRequirementPatch(before, { ...value, quotes: [{ field, quote }] }, 'answered');
    if (r.dropped.length) throw new BriefClash(field);
    return api.request(path(id), {
      method: 'PATCH',
      body: bothOf(r.requirements, now.brief),
      schema: HomeProjectDetail,
      screenId: 'EC-J-06',
    });
  },

  /** A plan made inside an existing project: its brief starts from the form when it has none. */
  startFrom: async (id: string, brief: PlanBrief): Promise<void> => {
    const now = await briefApi.get(id);
    if (now.brief || now.requirements) return;
    await api.request(path(id), {
      method: 'PATCH',
      body: { brief, requirements: answersFromForm(brief) },
      schema: HomeProjectDetail,
      screenId: 'EC-J-06',
    });
  },
};

export const EXTRA_LABEL: Record<PlanExtra, string> = {
  pooja: 'Pooja room',
  study: 'Study',
  utility: 'Utility room',
  store: 'Store room',
  balcony: 'Balcony',
  foyer: 'Foyer',
};

export const BRIEF = {
  add: 'Add what you need',
  pick: 'What do you need?',
  change: (label: string) => `Change: ${label}`,
  save: 'Save',
  saving: 'Saving',
  off: 'Take this off the brief',
  checks: 'Tatva checks this against the plan.',
  person: 'A plan cannot show this, so you say when it is done.',
  failed: 'This could not be saved. Try again.',
  clash: 'This does not fit with another answer. Change that one first.',
  why: 'Why?',
  whyLess: 'Hide why',
  options: 'See options',
  optionsLess: 'Hide options',
  done: 'This is done',
  calculated: 'Calculated',
  provided: 'From you',
  board: 'From your board',
  checkedOn: (v: number) => `Checked against version ${v} of the plan.`,
  confirmedOn: (by: string, v: number) => `${by} confirmed this on version ${v} of the plan.`,
  noPlan: 'There is no plan to check this against yet.',
  openWhy: 'Tatva looked at the chosen plan and did not find it.',
  personWhy: 'A plan drawing cannot show this, so a person confirms it.',
  fields: {
    bedrooms: { title: 'Bedrooms', label: 'How many bedrooms you want' },
    bathrooms: { title: 'Bathrooms', label: 'How many bathrooms you want' },
    kitchen: { title: 'Kitchen', label: 'The kitchen you want' },
    extras: { title: 'Other rooms', label: 'The other rooms you want' },
    parking_cars: { title: 'Parking', label: 'How many cars to park' },
    floors: { title: 'Floors', label: 'How many floors you want' },
    elder_bedroom_ground: {
      title: 'A bedroom for an elder',
      label: 'A bedroom on the ground floor for an elder',
    },
    wishes: { title: 'Something else', label: 'In your own words' },
    budget: { title: 'Budget', label: 'The level of finish you have in mind' },
  } satisfies Record<BriefField, { title: string; label: string }>,
  kitchens: { open: 'Open', closed: 'Closed' },
  budgets: {
    unknown: 'Not sure yet',
    essential: 'Essential',
    comfort: 'Comfort',
    premium: 'Premium',
    luxury: 'Luxury',
  },
  yes: 'Yes',
  no: 'No',
  wishExample: 'For example, a sunny corner to read in',
  wishEmpty: 'Write what you want.',
  wishFull: 'You have added ten of these, the most a brief holds.',
} as const;
