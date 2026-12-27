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
import { localised } from './i18n';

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
  'city',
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

export const BRIEF = localised({
  en: {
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
    needsConnection: 'Needs a connection',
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
      city: { title: 'City', label: 'The city your home is in' },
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
    cityExample: 'For example, Gurugram',
    cityEmpty: 'Write the name of your city.',
    cityWhy: 'Find professionals starts with this city.',
    wishEmpty: 'Write what you want.',
    wishFull: 'You have added ten of these, the most a brief holds.',
  } as const,
  hi: {
    add: 'अपनी ज़रूरत जोड़ें',
    pick: 'आपको क्या चाहिए?',
    change: (label: string) => `बदलें: ${label}`,
    save: 'सहेजें',
    saving: 'सहेजा जा रहा है',
    off: 'इसे ज़रूरतों से हटाएँ',
    checks: 'Tatva इसे नक्शे से मिलाकर देखता है।',
    person: 'नक्शा यह नहीं दिखा सकता, इसलिए पूरा होने पर आप बताते हैं।',
    failed: 'यह सहेजा नहीं जा सका। फिर कोशिश करें।',
    clash: 'यह किसी और जवाब से मेल नहीं खाता। पहले उसे बदलें।',
    why: 'क्यों?',
    whyLess: 'कारण छिपाएँ',
    options: 'विकल्प देखें',
    optionsLess: 'विकल्प छिपाएँ',
    done: 'यह हो गया',
    needsConnection: 'कनेक्शन चाहिए',
    calculated: 'गणना से',
    provided: 'आपसे मिला',
    board: 'आपके बोर्ड से',
    checkedOn: (v: number) => `नक्शे के संस्करण ${v} से मिलाकर देखा गया।`,
    confirmedOn: (by: string, v: number) => `${by} ने नक्शे के संस्करण ${v} पर इसकी पुष्टि की।`,
    noPlan: 'मिलाने के लिए अभी कोई नक्शा नहीं है।',
    openWhy: 'Tatva ने चुने हुए नक्शे में देखा, पर यह नहीं मिला।',
    personWhy: 'नक्शा यह नहीं दिखा सकता, इसलिए कोई व्यक्ति इसकी पुष्टि करता है।',
    fields: {
      bedrooms: { title: 'शयनकक्ष', label: 'आपको कितने शयनकक्ष चाहिए' },
      bathrooms: { title: 'बाथरूम', label: 'आपको कितने बाथरूम चाहिए' },
      kitchen: { title: 'रसोई', label: 'आपको कैसी रसोई चाहिए' },
      extras: { title: 'दूसरे कमरे', label: 'आपको और कौन से कमरे चाहिए' },
      parking_cars: { title: 'पार्किंग', label: 'कितनी कारों की जगह चाहिए' },
      floors: { title: 'मंज़िलें', label: 'आपको कितनी मंज़िलें चाहिए' },
      elder_bedroom_ground: {
        title: 'बुज़ुर्गों का शयनकक्ष',
        label: 'बुज़ुर्गों के लिए भूतल पर शयनकक्ष',
      },
      wishes: { title: 'कुछ और', label: 'अपने शब्दों में' },
      budget: { title: 'बजट', label: 'आप किस स्तर की फ़िनिश सोच रहे हैं' },
      city: { title: 'शहर', label: 'आपका घर किस शहर में है' },
    },
    kitchens: { open: 'खुली', closed: 'बंद' },
    budgets: {
      unknown: 'अभी तय नहीं',
      essential: 'ज़रूरी',
      comfort: 'आरामदायक',
      premium: 'प्रीमियम',
      luxury: 'लक्ज़री',
    },
    yes: 'हाँ',
    no: 'नहीं',
    wishExample: 'जैसे, पढ़ने के लिए धूप वाला कोना',
    cityExample: 'जैसे, गुरुग्राम',
    cityEmpty: 'अपने शहर का नाम लिखें।',
    cityWhy: 'प्रोफ़ेशनल की खोज इसी शहर से शुरू होती है।',
    wishEmpty: 'लिखें कि आपको क्या चाहिए।',
    wishFull: 'आप ऐसी दस बातें जोड़ चुके हैं, इससे ज़्यादा नहीं जुड़ सकतीं।',
  },
});
