/**
 * HZ-01 section 6: finding a trade by typing. Other words people use for each trade, in English,
 * Hindi and Hindi written in English letters. Search only: none of these words is ever shown.
 * The Hindi words wait for a native reader, like the rest of the Hindi catalogue.
 */
const WORDS: Record<string, readonly string[]> = {
  'interior-designers': ['interior decorator', 'इंटीरियर डिज़ाइनर', 'सजावट', 'sajawat'],
  contractors: ['civil contractor', 'builder', 'ठेकेदार', 'thekedar'],
  carpenters: ['carpentry', 'wood work', 'बढ़ई', 'badhai', 'barhai', 'मिस्त्री', 'mistri'],
  architects: ['architecture', 'वास्तुकार', 'vastukar', 'आर्किटेक्ट'],
  electricians: ['electrical', 'wiring', 'बिजली', 'bijli', 'इलेक्ट्रीशियन'],
  furniture: ['sofa', 'फर्नीचर', 'farnichar'],
  plumbers: ['plumbing', 'pipe', 'नल', 'nal', 'प्लंबर'],
  painters: ['painting', 'पेंटर', 'रंगाई', 'rangai', 'पुताई', 'putai'],
  modular: ['modular kitchen', 'wardrobe', 'मॉड्यूलर किचन', 'रसोई', 'rasoi'],
  lighting: ['lights', 'लाइट', 'रोशनी', 'roshni'],
  flooring: ['tiles', 'tiler', 'टाइल', 'फर्श', 'farsh'],
  'false-ceiling': ['pop', 'gypsum', 'plaster of paris', 'फॉल्स सीलिंग', 'छत', 'chhat'],
  'civil-site': ['mason', 'masonry', 'राजमिस्त्री', 'rajmistri', 'निर्माण', 'nirman'],
  'marble-stone': ['granite', 'संगमरमर', 'sangmarmar', 'पत्थर', 'patthar'],
  'home-automation': ['smart home', 'स्मार्ट होम'],
  'full-home-interiors': ['turnkey', 'whole house', 'पूरा घर', 'poora ghar'],
  waterproofing: ['leakage', 'seepage', 'वॉटरप्रूफिंग', 'सीलन', 'seelan'],
  landscape: ['garden', 'gardener', 'बगीचा', 'bagicha', 'माली', 'mali'],
  'vastu-consultants': ['vaastu', 'वास्तु', 'vastu shastra'],
};

const plain = (s: string) => s.normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ');

/** Whether a trade answers what was typed: in its name, or in another word for it. */
export function tradeMatches(trade: { slug: string; name: string }, typed: string): boolean {
  const q = plain(typed);
  if (!q) return true;
  return [trade.name, ...(WORDS[trade.slug] ?? [])].some((w) => plain(w).includes(q));
}
