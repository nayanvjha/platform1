import { defineCopy } from './index';

/** Home: the next step, the photo lead, "Describe the room", the blocks and the Start sheet. */
export const HOME = defineCopy({
  // The next-step card.
  'home.next.reason': {
    en: 'Suggested by your project',
    hi: 'आपके प्रोजेक्ट के हिसाब से सुझाव',
    review: 'draft',
  },
  'home.next.draft_enquiry': {
    en: 'Continue your message',
    hi: 'अपना संदेश पूरा करें',
    review: 'draft',
  },
  'home.next.draft_enquiry_to': {
    en: 'Continue your message to {name}',
    hi: '{name} को अपना संदेश पूरा करें',
    review: 'draft',
  },
  'home.next.draft_quote': {
    en: 'Continue your quote for {name}',
    hi: '{name} के लिए अपना कोटेशन पूरा करें',
    review: 'draft',
  },
  'home.next.draft_hide': {
    en: 'Hide this. Your words stay saved',
    hi: 'इसे छिपाएँ। आपके शब्द सुरक्षित रहेंगे',
    review: 'draft',
  },
  'home.next.not_now': { en: 'Not now', hi: 'अभी नहीं', review: 'draft' },
  'home.next.not_now_name': {
    en: 'Not now, hide this step for 24 hours',
    hi: 'अभी नहीं, यह कदम 24 घंटे के लिए छिपाएँ',
    review: 'draft',
  },
  'home.next.first_title': {
    en: 'Start your first project',
    hi: 'अपना पहला प्रोजेक्ट शुरू करें',
    review: 'draft',
  },
  'home.next.failed': {
    en: 'Could not load your next step',
    hi: 'आपका अगला कदम लोड नहीं हो सका',
    review: 'draft',
  },
  'home.next.work_safe': {
    en: 'Your work is safe.',
    hi: 'आपका काम सुरक्षित है।',
    review: 'draft',
  },
  'home.next.last_updated': {
    en: 'Last updated {when}',
    hi: 'आख़िरी अपडेट {when}',
    review: 'draft',
  },
  // The photo-led "Redesign my room" lead.
  'home.lead.title': {
    en: 'See your room in a new style',
    hi: 'अपने कमरे को नए अंदाज़ में देखें',
    review: 'draft',
  },
  'home.lead.before': { en: 'Before', hi: 'पहले', review: 'draft' },
  'home.lead.after': { en: 'After', hi: 'बाद में', review: 'draft' },
  'home.lead.show_before': { en: 'Show before', hi: 'पहले की फ़ोटो दिखाएँ', review: 'draft' },
  'home.lead.show_after': { en: 'Show after', hi: 'बाद की फ़ोटो दिखाएँ', review: 'draft' },
  'home.lead.divider': {
    en: 'Before and after divider',
    hi: 'पहले और बाद के बीच की रेखा',
    review: 'draft',
  },
  'home.lead.sample_line': {
    en: 'Sample room. After made with Tatva AI.',
    hi: 'नमूना कमरा। बाद की तस्वीर Tatva AI से बनी है।',
    review: 'draft',
  },
  'home.lead.sample_after': {
    en: 'Sample room, redesigned with Tatva AI',
    hi: 'नमूना कमरा, Tatva AI से नया डिज़ाइन',
    review: 'draft',
  },
  'home.lead.more': { en: 'More with Tatva AI', hi: 'Tatva AI से और भी', review: 'draft' },
  'home.lead.start_from': {
    en: 'Or start from',
    hi: 'या यहाँ से शुरू करें',
    review: 'draft',
  },
  // "Describe the room you want" (UX-04 FR-4).
  'home.describe.label': {
    en: 'Describe the room you want',
    hi: 'आपको कैसा कमरा चाहिए, लिखिए',
    review: 'draft',
  },
  'home.describe.hint': {
    en: 'For example: a calm bedroom with warm wood',
    hi: 'जैसे: हल्की लकड़ी वाला शांत बेडरूम',
    review: 'draft',
  },
  'home.describe.helper': {
    en: 'Tatva AI starts only after you check the details and choose Go.',
    hi: 'Tatva AI तभी शुरू होगा जब आप जानकारी देखकर आगे बढ़ेंगे।',
    review: 'draft',
  },
  'home.describe.go': {
    en: 'Continue with Tatva AI',
    hi: 'Tatva AI के साथ आगे बढ़ें',
    review: 'draft',
  },
  'home.describe.offline': {
    en: 'You are offline. Connect to continue with Tatva AI.',
    hi: 'आप ऑफ़लाइन हैं। Tatva AI के साथ आगे बढ़ने के लिए इंटरनेट से जुड़ें।',
    review: 'draft',
  },
  // The Start sheet (design 114).
  'home.start.title': {
    en: 'What would you like to design today?',
    hi: 'आज आप क्या डिज़ाइन करना चाहेंगे?',
    review: 'draft',
  },
  'home.start.button': { en: 'Start', hi: 'शुरू करें', review: 'draft' },
  // The blocks (designs 015, 016 and 017).
  'home.blocks.continue': { en: 'Continue', hi: 'जारी रखें', review: 'draft' },
  'home.blocks.projects': { en: 'Your projects', hi: 'आपके प्रोजेक्ट', review: 'draft' },
  'home.blocks.waiting': { en: 'Waiting on you', hi: 'आपके लिए रुके काम', review: 'draft' },
  'home.blocks.see_all': { en: 'See all', hi: 'सभी देखें', review: 'draft' },
  'home.blocks.picture_not_loaded': {
    en: 'Picture not loaded',
    hi: 'तस्वीर लोड नहीं हुई',
    review: 'draft',
  },
  'home.blocks.waiting_pill': { en: '{n} waiting', hi: '{n} इंतज़ार में', review: 'draft' },
  'home.blocks.review': { en: 'Review', hi: 'देखें', review: 'draft' },
  'home.blocks.answer': { en: 'Answer', hi: 'जवाब दें', review: 'draft' },
  'home.blocks.open': { en: 'Open', hi: 'खोलें', review: 'draft' },
  'home.blocks.search': { en: 'Search', hi: 'खोजें', review: 'draft' },
  'home.blocks.last_updated': {
    en: 'Last updated {time}',
    hi: '{time} पर अपडेट हुआ',
    notes:
      'Also over a copy shown while online because the last read failed: never passed off as live.',
    review: 'draft',
  },
  'home.blocks.jobs': { en: 'Jobs in progress', hi: 'चल रहे काम', review: 'draft' },
  'home.blocks.saved': { en: 'Recently saved', hi: 'हाल में सहेजा गया', review: 'draft' },
  'home.blocks.ideas': { en: 'Saved for you', hi: 'आपके लिए चुने गए', review: 'draft' },
  'home.blocks.ideas_sub': {
    en: 'Ideas from professionals on Tatva',
    hi: 'Tatva के प्रोफ़ेशनल के आइडिया',
    review: 'draft',
  },
  'home.blocks.job_proposed': { en: 'Proposed', hi: 'प्रस्तावित', review: 'draft' },
  'home.blocks.job_active': { en: 'Active', hi: 'चालू', review: 'draft' },
  'home.blocks.job_handover': { en: 'Handover', hi: 'हैंडओवर', review: 'draft' },
  'home.blocks.next_milestone': { en: 'Next: {title}', hi: 'आगे: {title}', review: 'draft' },
  'home.blocks.next_milestone_on': {
    en: 'Next: {title}, {date}',
    hi: 'आगे: {title}, {date}',
    review: 'draft',
  },
  'home.blocks.next_accept': {
    en: 'Next: Waiting for the client to accept',
    hi: 'आगे: ग्राहक की मंज़ूरी का इंतज़ार',
    review: 'draft',
  },
  'home.blocks.next_accept_by': {
    en: 'Next: Waiting for {client} to accept',
    hi: 'आगे: {client} की मंज़ूरी का इंतज़ार',
    review: 'draft',
  },
  'home.blocks.last_activity': {
    en: 'Last activity {date}',
    hi: 'पिछली गतिविधि {date}',
    review: 'draft',
  },
  'home.blocks.client_unknown': { en: 'Client', hi: 'ग्राहक', review: 'draft' },
  'home.blocks.saved_untitled': { en: 'Saved item', hi: 'सहेजी गई चीज़', review: 'draft' },
  // What each "Waiting on you" row asks for.
  'home.waiting.review_estimate': {
    en: 'Quote to review',
    hi: 'देखने के लिए अनुमान',
    review: 'draft',
  },
  'home.waiting.review_change': {
    en: 'Change to review',
    hi: 'देखने के लिए बदलाव',
    review: 'draft',
  },
  'home.waiting.send_estimate': {
    en: 'Quote to send',
    hi: 'भेजने के लिए अनुमान',
    review: 'draft',
  },
  'home.waiting.confirm_milestone': {
    en: 'Milestone to confirm',
    hi: 'पुष्टि के लिए पड़ाव',
    review: 'draft',
  },
  'home.waiting.confirm_milestones': {
    en: '{n} milestones to confirm',
    hi: 'पुष्टि के लिए {n} पड़ाव',
    review: 'draft',
  },
  'home.waiting.check_snag': {
    en: 'Fixed snag to check',
    hi: 'जाँचने के लिए ठीक की गई कमी',
    review: 'draft',
  },
  'home.waiting.check_snags': {
    en: '{n} fixed snags to check',
    hi: 'जाँचने के लिए {n} ठीक की गई कमियाँ',
    review: 'draft',
  },
  'home.waiting.accept_handover': {
    en: 'Handover to accept',
    hi: 'स्वीकार करने के लिए हैंडओवर',
    review: 'draft',
  },
  'home.waiting.invite': {
    en: 'You are invited to a project',
    hi: 'आपको एक प्रोजेक्ट में बुलाया गया है',
    review: 'draft',
  },
  'home.waiting.invite_from': {
    en: '{who} invited you to a project',
    hi: '{who} ने आपको एक प्रोजेक्ट में बुलाया',
    review: 'draft',
  },
  'home.waiting.plan_review': {
    en: 'A plan is waiting for your review',
    hi: 'एक नक्शा आपके देखने के लिए रुका है',
    review: 'draft',
  },
  'home.waiting.plan_review_from': {
    en: '{who} asked you to review a plan',
    hi: '{who} ने आपसे एक नक्शा देखने को कहा',
    review: 'draft',
  },
  'home.waiting.site_visit': {
    en: 'A site visit is waiting for your answer',
    hi: 'साइट पर आने का अनुरोध आपके जवाब के लिए रुका है',
    review: 'draft',
  },
  'home.waiting.site_visit_from': {
    en: '{who} asked for a site visit',
    hi: '{who} ने साइट पर आने को कहा',
    review: 'draft',
  },
  'home.waiting.plan_approval': {
    en: 'A plan is waiting for your approval',
    hi: 'एक नक्शा आपकी मंज़ूरी के लिए रुका है',
    review: 'draft',
  },
  // The professional's later blocks (designs 088 and 016).
  'home.more.sent': {
    en: 'Waiting on the client',
    hi: 'ग्राहक के जवाब का इंतज़ार',
    review: 'draft',
  },
  'home.more.estimate': { en: 'Quote version {v}', hi: 'अनुमान, संस्करण {v}', review: 'draft' },
  'home.more.change': {
    en: 'Changed quote, version {v}',
    hi: 'बदला हुआ अनुमान, संस्करण {v}',
    review: 'draft',
  },
  'home.more.milestone': { en: 'Milestone', hi: 'पड़ाव', review: 'draft' },
  'home.more.milestone_named': { en: 'Milestone: {title}', hi: 'पड़ाव: {title}', review: 'draft' },
  'home.more.handover': { en: 'Handover', hi: 'हैंडओवर', review: 'draft' },
  'home.more.sent_on': { en: '{job}, sent {day}', hi: '{job}, {day} को भेजा', review: 'draft' },
  'home.more.briefs': { en: 'Briefs to read', hi: 'पढ़ने के लिए ज़रूरतें', review: 'draft' },
  'home.more.a_homeowner': {
    en: 'A homeowner',
    hi: 'एक घर मालिक',
    notes: 'Stands in for {who} below when the name is not known.',
    review: 'draft',
  },
  'home.more.shared_brief': {
    en: '{who} shared a brief: {project}',
    hi: '{who} ने अपनी ज़रूरतें भेजीं: {project}',
    review: 'draft',
  },
  'home.more.shared_project': {
    en: '{who} shared a project: {project}',
    hi: '{who} ने एक प्रोजेक्ट भेजा: {project}',
    review: 'draft',
  },
  'home.more.shared_on': { en: 'Shared {day}', hi: '{day} को भेजा', review: 'draft' },
  'home.more.people': {
    en: 'Work with professionals',
    hi: 'प्रोफ़ेशनल के साथ काम करें',
    review: 'draft',
  },
  'home.more.people_line': {
    en: 'Professionals on your projects.',
    hi: 'आपके प्रोजेक्ट के प्रोफ़ेशनल।',
    review: 'draft',
  },
  'home.more.verified': {
    en: 'Verified professional',
    hi: 'सत्यापित प्रोफ़ेशनल',
    review: 'draft',
  },
  'home.more.verified_label': {
    en: 'Verified professional. See what was checked',
    hi: 'सत्यापित प्रोफ़ेशनल। देखें कि क्या जाँचा गया',
    review: 'draft',
  },
});
