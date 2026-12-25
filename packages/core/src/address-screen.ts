/**
 * Postal addresses in words people type, the Indian way of writing them. Pure. An address is a run of
 * parts beside each other (a numbered home, a name, a street or building word, a pincode), so each
 * rule reads neighbours only: "plot 40", "the road is noisy" and "we paid 650000" are ordinary talk.
 * It reads shapes, not maps: a bare name of a place is not an address here.
 */

/** Words that show the text around a number is a sentence, not an address. */
const SENTENCE_WORDS = new Set(
  (
    'a an the of in on for our your their his her my its this that these those and or but with from by to as at is was ' +
    'are were be been has have had did do we they he she it who which so then than very too also only just about around over ' +
    'suits looks look new old big small wide narrow busy broken main side more most many few each every other same ' +
    'bhk rk bedroom bedrooms room rooms bathroom bathrooms floor floors storey storeys unit units time times day days ' +
    'week weeks month months year years hour hours ft feet foot sq sqft m metre metres meter meters km inch inches mm cm ' +
    'percent lakh lakhs crore rs inr rupees luxury modern different similar beautiful designer designers people street'
  ).split(' '),
);
const HOME_WORD =
  'flat|house|plot|door|shop|villa|tower|wing|block|bungalow|quarter|apartment|apt|sco|scf|h';
/** "Flat 402", "Flat no. 1203", "H.No. 1-8-303/34", "Flat-402", "SCO 45", "Door #7". */
const NAMED_HOME = `\\b(?:${HOME_WORD})\\b\\s{0,2}\\.?\\s{0,2}(?:(?:no|number)\\b\\s{0,2}\\.?)?\\s{0,2}[-#:]?\\s{0,2}(?:[a-z]{1,2}-?)?\\d[\\da-z/-]{0,12}`;
/** "B-204", "C 14,", "A/12", "E-9/14", "#45", "8-2-293/82". Capital letters only, so "covid-19" is no home. */
const DOOR_CODE =
  '(?<![\\w-])[A-Z]{1,2}[-/]\\d{1,4}[A-Z]?(?:/\\d{1,4})?\\b|(?<![\\w-])[A-Z] \\d{1,4}(?=,)|#\\s?\\d{1,5}\\b|(?<![\\w/.-])\\d{1,3}-\\d{1,3}-\\d{1,4}(?:/\\d{1,4})?(?=,)';
/** "3rd floor,", "Ground floor,": what follows is read like the rest of a home. */
const FLOOR = '\\b(?:\\d{1,2}(?:st|nd|rd|th)|ground|first|second|third|top) floor(?=,)';
const PLACE_WORD =
  'street|road|marg|gali|lane|nagar|colony|apartments?|society|enclave|vihar|layout|heights|towers|residency|residences|salai|avenue|chowk|bazaar|bazar|extension|lines|building|village|town|kunj|puram|bagh';
/** Parts that need no name of their own in front. */
const NUMBERED_PLACE =
  '(?:sector|phase)\\s?-?\\s?\\d{1,3}[A-Za-z]?\\b|(?:road|street) no\\.? ?\\d{1,3}\\b|\\d{1,2}(?:st|nd|rd|th)\\s(?:cross|main)\\b';

const HOME = new RegExp(`${ci(NAMED_HOME)}|${DOOR_CODE}|${ci(FLOOR)}`, 'g');
const AFTER_PLACE = new RegExp(`^[\\s,.;-]{0,3}(?:${NUMBERED_PLACE})`, 'i');
const BEFORE_PLACE = new RegExp(
  `(?:\\b(?:${PLACE_WORD})|sector\\s?-?\\s?\\d{1,3})[\\s,]{1,3}$`,
  'i',
);
const BARE_NUMBER = /(?<![\w/.,#-])\d{1,5}[A-Za-z]?(?:\/\d{1,4}[A-Za-z]?)?(?=[,\s])/g;
const WORD = /^([\s,.;:()-]{0,3})([\p{L}\d][\p{L}\d.'’&-]{0,24})/u;
const IS_PLACE = new RegExp(`^(?:${PLACE_WORD})$`, 'i');
/** "Lives at 402 Lodha Palava, Dombivli": at the start or after "at", two or three names, then another. */
const NUMBER_THEN_NAMES =
  /(?:^|\b[Aa]t\s|[Aa]ddress\s?[:-]?\s?|[,\n]\s?)\d{1,4}[A-Z]?,?\s((?:[A-Z][a-z]+\s){1,2}[A-Z][a-z]+),\s?[A-Z][a-z]+/g;
const LANDMARK = /\b(near|behind|opposite|opp\.?|beside|next to) the\b/gi;
const NAME = /^[A-Z][A-Za-z.'’&]*$/;
/** A pincode straight after a place name, or after the word pin. */
const PINCODE =
  /\bpin\s?(?:code)?\s{0,2}[:.-]?\s{0,2}[1-9]\d{2}\s?\d{3}(?!\d)|(?:([A-Z][a-z]{2,})\s?[,-]\s{0,2}|[\p{L},]\s{1,2}([A-Z][a-z]{2,})\s{1,2})[1-9]\d{2}\s?\d{3}(?![\d,]|\.\d)/gu;
const NOT_A_PLACE =
  /^(?:Rs|Inr|Paid|Cost|Costs|Budget|Spent|About|Around|Only|Total|Quoted|Quote|For|Was|Under|Over|January|February|March|April|May|June|July|August|September|October|November|December)$/;
/** Hindi script has no capitals: a numbered home and a place word close together, or a number and a road. */
const HINDI =
  /(?:फ्लैट|मकान|प्लॉट|प्लाट|दुकान|घर)\s{0,2}(?:नंबर|नं\.?|संख्या)\s{0,2}[\d०-९]{1,5}|(?:फ्लैट|मकान|प्लॉट|प्लाट|दुकान|घर)\s{0,2}[\d०-९]{1,5}[^।]{0,40}(?:रोड|मार्ग|गली|नगर|कॉलोनी|सेक्टर|विहार)|[\d०-९]{1,5}[\s,]{1,3}\p{L}[\p{L}\p{M}]{0,20}\s(?:रोड|मार्ग)/u;

/** The same pattern in either case, for use beside a part that must keep its capitals. */
function ci(source: string): string {
  return source.replace(/\\.|\(\?:|\[[^\]]*\]|[a-z]/g, (t) =>
    t === '[a-z]'
      ? '[A-Za-z]'
      : t === '[\\da-z/-]'
        ? '[\\dA-Za-z/-]'
        : /^[a-z]$/.test(t)
          ? `[${t}${t.toUpperCase()}]`
          : t,
  );
}

/** Up to five words after `from`, with the mark in front of each; stops at a sentence end. */
function wordsAfter(text: string, from: number): { word: string; end: string }[] {
  const out: { word: string; end: string }[] = [];
  let rest = text.slice(from, from + 120);
  while (out.length < 5) {
    const m = WORD.exec(rest);
    if (!m || (out.length > 0 && /[;:()]/.test(m[1]!))) break;
    rest = rest.slice(m[0].length);
    const word = m[2]!.replace(/[.'’-]+$/, '');
    out.push({ word, end: m[2]!.endsWith('.') ? '.' : (rest[0] ?? '') });
  }
  return out;
}

/** Whether the words after a number run on to a place word with only names between. */
function runsToPlace(words: { word: string; end: string }[], bare: boolean): boolean {
  for (let i = 0; i < words.length; i += 1) {
    const { word, end } = words[i]!;
    if (i > 0 && IS_PLACE.test(word)) {
      const between = words.slice(0, i).map((w) => w.word);
      if (!bare || between.every((w) => NAME.test(w) || /^\d{1,2}(?:st|nd|rd|th)$/.test(w)))
        return true;
      // "12 station road, indore": small letters count only when the road ends the part.
      return between.length === 1 && /^(?:[,.;\n]|)$/.test(end);
    }
    if (SENTENCE_WORDS.has(word.toLowerCase())) return false;
  }
  return false;
}

export function containsAddress(input: string): boolean {
  const text = input.replace(LANDMARK, '$1');
  if (HINDI.test(text)) return true;
  for (const m of text.matchAll(PINCODE)) {
    if (!NOT_A_PLACE.test(m[1] ?? m[2] ?? '')) return true;
  }
  for (const m of text.matchAll(HOME)) {
    const end = m.index + m[0].length;
    if (AFTER_PLACE.test(text.slice(end, end + 30))) return true;
    const words = wordsAfter(text, end);
    if (runsToPlace(words, false)) return true;
    const [first, second] = words;
    const named = (w?: { word: string }) =>
      !!w && NAME.test(w.word) && !SENTENCE_WORDS.has(w.word.toLowerCase());
    // "Villa 23 Palm Meadows", "Tower B, Godrej Woods"; one name must close: "Flat 12, Baner".
    if (named(first) && (named(second) || /^(?:[,.;\n]|)$/.test(first!.end))) return true;
    // "Lotus Apartments, flat 402", unless the number counts something: "flat 3 BHK".
    const counts = first && SENTENCE_WORDS.has(first.word.toLowerCase());
    if (!counts && BEFORE_PLACE.test(text.slice(Math.max(0, m.index - 30), m.index))) return true;
  }
  for (const m of text.matchAll(NUMBER_THEN_NAMES)) {
    if (!m[1]!.split(' ').some((w) => SENTENCE_WORDS.has(w.toLowerCase()))) return true;
  }
  for (const m of text.matchAll(BARE_NUMBER)) {
    // A year is not a door: "in 2024 MG Road was dug up".
    if (/^(?:19|20)\d\d$/.test(m[0])) continue;
    const end = m.index + m[0].length;
    if (/^[\s,]{1,3}\d{1,2}(?:st|nd|rd|th)\s(?:cross|main)\b/i.test(text.slice(end, end + 20)))
      return true;
    if (runsToPlace(wordsAfter(text, end), true)) return true;
  }
  return false;
}
