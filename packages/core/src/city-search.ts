import { cityName } from './places';

/**
 * PT-01 FR-2: finding a city by typing, in English or Hindi. The other names people use for each
 * city: the Hindi spelling, a former name and common English spellings. Search only, as in
 * `trade-search.ts`: none of these names is ever shown, the city keeps the name it has.
 * The Hindi names wait for a native reader, like the rest of the Hindi catalogue.
 */
const NAMES: Record<string, readonly string[]> = {
  gurugram: ['gurgaon', 'गुरुग्राम', 'गुरूग्राम', 'गुड़गांव', 'गुड़गाँव'],
  'new-delhi': ['dilli', 'नई दिल्ली', 'दिल्ली'],
  delhi: ['new delhi', 'dilli', 'दिल्ली', 'नई दिल्ली'],
  noida: ['नोएडा'],
  'greater-noida': ['ग्रेटर नोएडा'],
  ghaziabad: ['गाज़ियाबाद'],
  faridabad: ['फ़रीदाबाद'],
  mumbai: ['bombay', 'मुंबई', 'मुम्बई', 'बंबई'],
  'navi-mumbai': ['new bombay', 'नवी मुंबई', 'नवी मुम्बई'],
  thane: ['ठाणे'],
  pune: ['poona', 'पुणे', 'पूना'],
  nagpur: ['नागपुर'],
  nashik: ['nasik', 'नासिक', 'नाशिक'],
  bengaluru: ['bangalore', 'बेंगलुरु', 'बेंगलूरु', 'बैंगलोर', 'बंगलौर'],
  mysuru: ['mysore', 'मैसूरु', 'मैसूर'],
  chennai: ['madras', 'चेन्नई', 'मद्रास'],
  coimbatore: ['कोयंबटूर', 'कोयम्बटूर'],
  hyderabad: ['हैदराबाद'],
  visakhapatnam: ['vizag', 'विशाखापत्तनम', 'विशाखापट्टनम'],
  kochi: ['cochin', 'कोच्चि', 'कोचीन'],
  thiruvananthapuram: ['trivandrum', 'तिरुवनंतपुरम', 'त्रिवेंद्रम'],
  kolkata: ['calcutta', 'कोलकाता', 'कलकत्ता'],
  bhubaneswar: ['bhubaneshwar', 'भुवनेश्वर'],
  guwahati: ['gauhati', 'गुवाहाटी'],
  ahmedabad: ['amdavad', 'अहमदाबाद'],
  surat: ['सूरत'],
  vadodara: ['baroda', 'वडोदरा', 'बड़ौदा'],
  rajkot: ['राजकोट'],
  jaipur: ['जयपुर'],
  jodhpur: ['जोधपुर'],
  udaipur: ['उदयपुर'],
  chandigarh: ['चंडीगढ़', 'चण्डीगढ़'],
  mohali: ['sahibzada ajit singh nagar', 'मोहाली'],
  ludhiana: ['लुधियाना'],
  amritsar: ['अमृतसर'],
  dehradun: ['dehra dun', 'देहरादून'],
  lucknow: ['लखनऊ'],
  kanpur: ['cawnpore', 'कानपुर'],
  agra: ['आगरा'],
  varanasi: ['banaras', 'benares', 'kashi', 'वाराणसी', 'बनारस', 'काशी'],
  prayagraj: ['allahabad', 'प्रयागराज', 'इलाहाबाद'],
  patna: ['पटना'],
  darbhanga: ['दरभंगा'],
  ranchi: ['रांची', 'राँची'],
  indore: ['इंदौर', 'इन्दौर'],
  bhopal: ['भोपाल'],
  raipur: ['रायपुर'],
  goa: ['गोवा'],
};

/**
 * One spelling to compare. The dot under a letter is dropped (फ़ and फ, ड़ and ड): many Hindi
 * keyboards leave it out, and Unicode writes the same letter in two ways.
 */
const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\u093c/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

const namesOf = (city: { slug: string; name: string }) =>
  [city.name, ...(NAMES[city.slug] ?? [])].map(plain);

/** Whether a city answers what was typed: in its name, or in another name for it. */
export function cityMatches(city: { slug: string; name: string }, typed: string): boolean {
  const q = plain(typed);
  return !q || namesOf(city).some((n) => n.includes(q));
}

/** The city whose whole name, or another name for it, was typed; undefined when there is none. */
export function cityNamed<T extends { slug: string; name: string }>(
  cities: readonly T[],
  typed: string,
): T | undefined {
  const q = plain(typed);
  return q ? cities.find((c) => namesOf(c).includes(q)) : undefined;
}

/**
 * INT-01 FR-6: a city as somebody wrote it on a project ("Gurgaon", "Indore, Madhya Pradesh"), as
 * the slug the directory filters by. Null when the words hold no name that could be one.
 */
export function citySlug(typed: string): string | null {
  const name = typed.split(',')[0]!;
  const known = cityNamed(
    Object.keys(NAMES).map((slug) => ({ slug, name: cityName(slug) })),
    name,
  );
  if (known) return known.slug;
  const slug = name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return slug && slug.length <= 60 ? slug : null;
}

/** The small words around a city in a search: "plumber in Noida", "plumber near Noida". */
const JOINERS = new Set(['in', 'at', 'near', 'from', 'mein', 'me', 'में']);

/**
 * A city named inside a search ("plumber Noida"), and the words left without it. The longest name
 * wins ("greater noida" over "noida"). Several slugs when one name is used for more than one of
 * them ("new delhi"). Null when no whole word, or run of words, is a city.
 */
export function cityInSearch(typed: string): { slugs: string[]; rest: string } | null {
  const words = plain(typed).split(' ').filter(Boolean);
  const cities = Object.keys(NAMES).map((slug) => ({ slug, name: cityName(slug) }));
  for (let run = Math.min(4, words.length); run > 0; run--)
    for (let at = words.length - run; at >= 0; at--) {
      const name = words
        .slice(at, at + run)
        .join(' ')
        .replace(/^[,.]+|[,.]+$/g, '');
      const slugs = cities.filter((c) => namesOf(c).includes(name)).map((c) => c.slug);
      if (!slugs.length) continue;
      const before = words.slice(0, at);
      while (before.length && JOINERS.has(before.at(-1)!)) before.pop();
      const after = words.slice(at + run);
      while (after.length && JOINERS.has(after[0]!)) after.shift();
      return { slugs, rest: [...before, ...after].join(' ').replace(/[,.\s]+$/g, '') };
    }
  return null;
}

const NOBODY = [
  'Nobody here lists ',
  ' as a place they work, so these are from other places.',
] as const;

/** Said when a search named a city and was answered without it. */
export const nobodyInCity = (city: string) => `${NOBODY[0]}${city}${NOBODY[1]}`;

/** That line among the lines that explain a list, so a page can show it in the open. */
export const nobodyInCityLine = (lines: readonly string[]): string | null =>
  lines.find((l) => l.startsWith(NOBODY[0]) && l.endsWith(NOBODY[1])) ?? null;
