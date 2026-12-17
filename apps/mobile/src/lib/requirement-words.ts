import { REQUIREMENT_STATUS_LABELS, type RequirementRow } from '@tatva/contracts';
import { activeLocale } from './i18n';

/**
 * The server writes a requirement and its reason in English (`evaluateRequirements`). Each sentence
 * it can write is listed here, so a Hindi reader sees it in Hindi; anything a person typed, and any
 * new sentence, is shown as it came.
 */
const NUMBER = '(\\d+)';
const rule = (en: string, hi: string): [RegExp, string] => [new RegExp(`^${en}$`), hi];

const HINDI: readonly [RegExp, string][] = [
  rule(`${NUMBER} bedrooms?`, 'शयनकक्ष: $1'),
  rule(`${NUMBER} bathrooms?`, 'बाथरूम: $1'),
  rule(`${NUMBER} floors?`, 'मंज़िलें: $1'),
  rule(`Parking for ${NUMBER} cars?`, '$1 कार की पार्किंग'),
  rule('An open kitchen', 'खुली रसोई'),
  rule('A closed kitchen', 'बंद रसोई'),
  rule('A bedroom on the ground floor for an elder', 'भूतल पर बुज़ुर्गों का शयनकक्ष'),
  rule('A pooja room', 'पूजा कक्ष'),
  rule('A study', 'पढ़ाई का कमरा'),
  rule('A utility room', 'यूटिलिटी कमरा'),
  rule('A store room', 'भंडार'),
  rule('A balcony', 'बालकनी'),
  rule('A foyer', 'प्रवेश कक्ष'),
  rule(`The plan \\(version ${NUMBER}\\) has it`, 'नक्शे (संस्करण $1) में है'),
  rule(
    `The plan has ${NUMBER} bedrooms?; you asked for ${NUMBER}`,
    'नक्शे में $1 शयनकक्ष हैं; आपने $2 माँगे थे',
  ),
  rule(
    `The plan has ${NUMBER} bathrooms?; you asked for ${NUMBER}`,
    'नक्शे में $1 बाथरूम हैं; आपने $2 माँगे थे',
  ),
  rule(
    `The plan has ${NUMBER} floors?; you asked for ${NUMBER}`,
    'नक्शे में $1 मंज़िलें हैं; आपने $2 माँगी थीं',
  ),
  rule('The plan has no kitchen yet', 'नक्शे में अभी रसोई नहीं है'),
  rule('The plan has a open kitchen', 'नक्शे में रसोई खुली है'),
  rule('The plan has a closed kitchen', 'नक्शे में रसोई बंद है'),
  rule('The plan has no car porch', 'नक्शे में कार की जगह नहीं है'),
  rule('The plan has no bedroom on the ground floor', 'नक्शे में भूतल पर कोई शयनकक्ष नहीं है'),
  rule('The plan has no pooja room', 'नक्शे में पूजा कक्ष नहीं है'),
  rule('The plan has no study room', 'नक्शे में पढ़ाई का कमरा नहीं है'),
  rule('The plan has no utility room', 'नक्शे में यूटिलिटी कमरा नहीं है'),
  rule('The plan has no store room', 'नक्शे में भंडार नहीं है'),
  rule('The plan has no balcony room', 'नक्शे में बालकनी नहीं है'),
  rule('The plan has no foyer room', 'नक्शे में प्रवेश कक्ष नहीं है'),
  rule('The plot cannot fit everything asked for', 'इस प्लॉट में माँगी गई सब चीज़ें नहीं आ सकतीं'),
  rule('There is no saved plan to check yet', 'जाँचने के लिए अभी कोई सहेजा हुआ नक्शा नहीं है'),
  rule('Tatva cannot check this from the plan', 'Tatva इसे नक्शे से नहीं जाँच सकता'),
  rule(
    `Confirmed on version ${NUMBER}; please check again`,
    'संस्करण $1 पर पुष्टि हुई थी; कृपया फिर देखें',
  ),
  rule(`Confirmed by (.+) on version ${NUMBER}`, '$1 ने संस्करण $2 पर पुष्टि की'),
  rule('From your board', 'आपके बोर्ड से'),
];

const STATUS_HINDI: Record<RequirementRow['status'], string> = {
  met: 'पूरा हुआ',
  open: 'खुला',
  conflict: 'टकराव',
};

export function requirementStatusWord(status: RequirementRow['status']): string {
  return activeLocale() === 'hi' ? STATUS_HINDI[status] : REQUIREMENT_STATUS_LABELS[status];
}

/** A sentence of the server's, in the person's language. */
export function requirementSentence(text: string): string {
  if (activeLocale() !== 'hi') return text;
  for (const [en, hi] of HINDI) if (en.test(text)) return text.replace(en, hi);
  return text;
}

const ROOMS_HINDI: Readonly<Record<string, string>> = {
  'Living room': 'बैठक कक्ष',
  'Family lounge': 'फ़ैमिली लाउंज',
  Dining: 'भोजन कक्ष',
  Kitchen: 'रसोई',
  'Master bedroom': 'मुख्य शयनकक्ष',
  Bedroom: 'शयनकक्ष',
  'Kids bedroom': 'बच्चों का शयनकक्ष',
  "Children's bedroom": 'बच्चों का शयनकक्ष',
  'Guest bedroom': 'मेहमानों का शयनकक्ष',
  Bathroom: 'बाथरूम',
  'Pooja room': 'पूजा कक्ष',
  Pooja: 'पूजा कक्ष',
  Study: 'पढ़ाई का कमरा',
  Utility: 'यूटिलिटी',
  Store: 'भंडार',
  Balcony: 'बालकनी',
  Foyer: 'प्रवेश कक्ष',
  'Car porch': 'कार की जगह',
  Passage: 'गलियारा',
  Staircase: 'सीढ़ियाँ',
};

/** A room Tatva named reads in Hindi (with its number, as "Bedroom 2"); a name a person gave stays. */
export function roomWord(name: string): string {
  if (activeLocale() !== 'hi') return name;
  const [, base = name, number = ''] = /^(.*?)( \d+)?$/.exec(name) ?? [];
  const hi = ROOMS_HINDI[base];
  return hi ? `${hi}${number}` : name;
}
