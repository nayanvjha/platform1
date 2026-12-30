import { defineCopy } from './index';

/** Loading, empty, error, offline and no access (UX-03), a part switched off, one not set up. */
export const STATES = defineCopy({
  'states.loading.label': { en: 'Loading', hi: 'लोड हो रहा है', review: 'draft' },
  'states.empty.title': {
    en: 'Nothing here yet',
    hi: 'अभी यहाँ कुछ नहीं है',
    review: 'draft',
  },
  'states.error.title': {
    en: 'Could not load this',
    hi: 'यह लोड नहीं हो सका',
    review: 'draft',
  },
  'states.error.line': {
    en: 'Your work is safe.',
    hi: 'आपका काम सुरक्षित है।',
    review: 'draft',
  },
  'states.error.retry': { en: 'Retry', hi: 'फिर से कोशिश करें', review: 'draft' },
  'states.error.retrying': {
    en: 'Trying again',
    hi: 'फिर से कोशिश हो रही है',
    review: 'draft',
  },
  'states.error.not_charged': {
    en: 'Not charged.',
    hi: 'कोई चार्ज नहीं लगा।',
    notes: 'For a failed Tatva AI run where no allowance was used (SH-F20).',
    review: 'draft',
  },
  'states.offline.line': {
    en: 'You are offline. Showing what was saved on this phone.',
    hi: 'आप ऑफ़लाइन हैं। इस फ़ोन पर सेव की हुई चीज़ें दिख रही हैं।',
    review: 'draft',
  },
  'states.offline.line_web': {
    en: 'You are offline. Showing what was saved on this device.',
    hi: 'आप ऑफ़लाइन हैं। इस डिवाइस पर सेव की हुई चीज़ें दिख रही हैं।',
    notes: 'The same line for a browser.',
    review: 'draft',
  },
  'states.offline.last_synced': {
    en: 'Last synced {time}.',
    hi: 'आख़िरी सिंक {time}।',
    notes: 'Follows the offline line when the time is known.',
    review: 'draft',
  },
  'states.denied.title': {
    en: 'You do not have access to this project',
    hi: 'आपके पास इस प्रोजेक्ट का एक्सेस नहीं है',
    review: 'draft',
  },
  'states.denied.line': {
    en: 'Ask the owner to invite you.',
    hi: 'मालिक से कहें कि वे आपको इनवाइट करें।',
    review: 'draft',
  },
  'states.denied.request': { en: 'Request access', hi: 'एक्सेस माँगें', review: 'draft' },
  'states.denied.requested': {
    en: 'Asked. The owner has been told.',
    hi: 'माँग भेज दी गई। मालिक को बता दिया गया है।',
    review: 'draft',
  },
  'states.denied.back': { en: 'Back', hi: 'वापस', review: 'draft' },
  // A link to a part of Tatva that is switched off (EC-X-04).
  'states.not_available.title': {
    en: "This part of Tatva isn't available yet.",
    hi: 'Tatva का यह हिस्सा अभी उपलब्ध नहीं है।',
    review: 'draft',
  },
  'states.not_available.body': {
    en: 'Everything else on Tatva works as usual.',
    hi: 'Tatva पर बाकी सब कुछ हमेशा की तरह चल रहा है।',
    review: 'draft',
  },
  'states.not_available.action': { en: 'Go home', hi: 'होम पर जाएँ', review: 'draft' },
  // On, but something outside the code is missing (D-EC-02, EC-003).
  'states.not_set_up.title': {
    en: 'Not set up yet',
    hi: 'अभी सेट अप नहीं हुआ है',
    review: 'draft',
  },
  'states.not_set_up.ai_key': {
    en: "Tatva AI designs aren't switched on for this test version yet. Your photo and choices are saved, and you can continue as soon as it's ready.",
    hi: 'इस टेस्ट संस्करण में Tatva AI डिज़ाइन अभी चालू नहीं हैं। आपकी फ़ोटो और पसंद सहेज ली गई हैं; तैयार होते ही आप आगे बढ़ सकते हैं।',
    long: true,
    review: 'draft',
  },
  'states.not_set_up.rate_source': {
    en: "Prices for labour and materials aren't set up yet. Quantities are shown; costs are not.",
    hi: 'मज़दूरी और सामान के दाम अभी सेट अप नहीं हुए हैं। मात्राएँ दिखाई गई हैं, लागत नहीं।',
    review: 'draft',
  },
  'states.not_set_up.vastu_source': {
    en: 'Vastu checks use three basic preferences for now.',
    hi: 'वास्तु जाँच अभी तीन बुनियादी पसंद के आधार पर होती है।',
    review: 'draft',
  },
  'states.not_set_up.row_rules': {
    en: "Firm accounts aren't set up yet.",
    hi: 'फ़र्म के खाते अभी सेट अप नहीं हुए हैं।',
    review: 'draft',
  },
  // The shared error state's button.
  'states.error.again': { en: 'Try again', hi: 'फिर कोशिश करें', review: 'draft' },
  'states.error.again_busy': { en: 'Trying again', hi: 'फिर कोशिश हो रही है', review: 'draft' },
  'states.error.code': { en: 'Code: {code}', hi: 'कोड: {code}', review: 'draft' },
});
