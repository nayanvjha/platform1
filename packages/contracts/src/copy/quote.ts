import { defineCopy } from './index';

/**
 * The quote on the job's own screens and in the conversation. `QUOTE_WORDS` (`quote-words.ts`)
 * stays where it is: the main barrel exports it, and this namespace must stay out of the barrel.
 */
export const QUOTE = defineCopy({
  'quote.name': { en: 'Quote', hi: 'कोटेशन', review: 'draft' },
  'quote.revise': { en: 'Revise the quote', hi: 'कोटेशन बदलें', review: 'draft' },
  'quote.write': { en: 'Write the quote', hi: 'कोटेशन लिखें', review: 'draft' },
  'quote.review': { en: 'Review the quote', hi: 'कोटेशन देखें', review: 'draft' },
  'quote.create': {
    en: 'Create and write the quote',
    hi: 'बनाएँ और कोटेशन लिखें',
    review: 'draft',
  },
  'quote.to_review': { en: 'Quote to review', hi: 'देखने के लिए कोटेशन', review: 'draft' },
  'quote.changed_by': {
    en: '{first} changed the quote',
    hi: '{first} ने कोटेशन बदला',
    review: 'draft',
  },
  'quote.changed_mine': { en: 'You changed the quote', hi: 'आपने कोटेशन बदला', review: 'draft' },
  'quote.declined_body': {
    en: 'Revise the quote and send a new version.',
    hi: 'कोटेशन बदलकर नया संस्करण भेजें।',
    review: 'draft',
  },
  'quote.version': { en: 'Quote, version {v}', hi: 'कोटेशन, संस्करण {v}', review: 'draft' },
  'quote.version_scope': {
    en: 'Quote version {version}, {scope}',
    hi: 'कोटेशन, संस्करण {version}, {scope}',
    review: 'draft',
  },
  'quote.cancel_body': {
    en: '{first} will be told. The job and its quotes stay in your records.',
    hi: '{first} को बताया जाएगा। काम और उसके कोटेशन आपके रिकॉर्ड में रहेंगे।',
    review: 'draft',
  },
  'quote.none': { en: 'No quote yet', hi: 'अभी कोई कोटेशन नहीं', review: 'draft' },
  'quote.none_body': {
    en: '{first} has not sent a quote yet.',
    hi: '{first} ने अभी कोटेशन नहीं भेजा है।',
    review: 'draft',
  },
  'quote.not_found': {
    en: 'This quote is not available',
    hi: 'यह कोटेशन उपलब्ध नहीं है',
    review: 'draft',
  },
  'quote.newer': { en: 'A newer quote arrived', hi: 'नया कोटेशन आया है', review: 'draft' },
  'quote.see_newest': { en: 'See the newest quote', hi: 'सबसे नया कोटेशन देखें', review: 'draft' },
  'quote.plan_changed': {
    en: 'Plan changed since this quote',
    hi: 'इस कोटेशन के बाद नक्शा बदला है',
    review: 'draft',
  },
  'quote.for': { en: 'Quote for {title}', hi: '{title} का कोटेशन', review: 'draft' },
  'quote.accepted': { en: 'Quote accepted', hi: 'कोटेशन स्वीकार हुआ', review: 'draft' },
  'quote.accepted_mine': {
    en: 'You accepted the quote',
    hi: 'आपने कोटेशन स्वीकार किया',
    review: 'draft',
  },
  'quote.accepted_by': {
    en: '{first} accepted the quote',
    hi: '{first} ने कोटेशन स्वीकार किया',
    review: 'draft',
  },
  'quote.sent_mine': { en: 'You sent a new quote', hi: 'आपने नया कोटेशन भेजा', review: 'draft' },
  'quote.sent_by': {
    en: '{first} sent a new quote',
    hi: '{first} ने नया कोटेशन भेजा',
    review: 'draft',
  },
  'quote.total': { en: 'Quote total', hi: 'कोटेशन की कुल रकम', review: 'draft' },
  'quote.total_version': {
    en: 'Quote total, version {v}',
    hi: 'कोटेशन की कुल रकम, संस्करण {v}',
    review: 'draft',
  },
  'quote.start.menu': {
    en: 'A quote {first} can accept, kept with this chat',
    hi: 'ऐसा कोटेशन जिसे {first} स्वीकार कर सकें, इसी चैट के साथ',
    review: 'draft',
  },
  'quote.start.intro': {
    en: 'For {name}. Nothing is shown until you send the first quote.',
    hi: '{name} के लिए। पहला कोटेशन भेजने तक उन्हें कुछ नहीं दिखता।',
    review: 'draft',
  },
  'quote.activity_empty': {
    en: 'Quotes, milestones, snags and handover appear here as they happen.',
    hi: 'कोटेशन, पड़ाव, कमियाँ और हैंडओवर होते ही यहाँ दिखेंगे।',
    review: 'draft',
  },
  'quote.doc.total': { en: 'Total', hi: 'कुल रकम', review: 'draft' },
  'quote.doc.subtotal': { en: 'Before GST', hi: 'GST से पहले', review: 'draft' },
  'quote.doc.discount': { en: 'Discount', hi: 'छूट', review: 'draft' },
  'quote.doc.round_off': { en: 'Round off', hi: 'राउंड ऑफ़', review: 'draft' },
  'quote.doc.tax_row': {
    en: 'GST {rate}% on {taxable}',
    hi: '{taxable} पर GST {rate}%',
    review: 'draft',
  },
  'quote.doc.number': { en: '{number}, version {v}', hi: '{number}, संस्करण {v}', review: 'draft' },
  'quote.doc.version': { en: 'Version {v}', hi: 'संस्करण {v}', review: 'draft' },
  'quote.doc.valid_until': { en: 'Valid until {day}', hi: '{day} तक मान्य', review: 'draft' },
  'quote.doc.expired': { en: 'Expired', hi: 'समय निकल गया', review: 'draft' },
  'quote.doc.expired_ask': {
    en: 'Expired. Ask {name} for a new version.',
    hi: 'समय निकल गया। {name} से नया संस्करण माँगें।',
    review: 'draft',
  },
  'quote.doc.verified': {
    en: 'Verified professional. Tatva checked their identity.',
    hi: 'सत्यापित प्रोफ़ेशनल। Tatva ने उनकी पहचान जाँची है।',
    review: 'draft',
  },
  'quote.doc.not_verified': {
    en: 'Not verified by Tatva yet.',
    hi: 'Tatva ने अभी सत्यापित नहीं किया है।',
    review: 'draft',
  },
  'quote.doc.whole_home': { en: 'Whole home', hi: 'पूरा घर', review: 'draft' },
  'quote.doc.room_total': {
    en: '{room}, total {total}',
    hi: '{room}, कुल {total}',
    review: 'draft',
  },
  'quote.doc.quantity': {
    en: '{q} {unit} at {rate}',
    hi: '{q} {unit}, दर {rate}',
    review: 'draft',
  },
  'quote.doc.line_discount': { en: 'Discount {amount}', hi: 'छूट {amount}', review: 'draft' },
  'quote.doc.options': { en: 'Fee options', hi: 'फ़ीस के विकल्प', review: 'draft' },
  'quote.doc.options_help': {
    en: 'Choose one before you accept. Its fee is added to the total above.',
    hi: 'स्वीकार करने से पहले एक चुनें। उसकी फ़ीस ऊपर की कुल रकम में जुड़ती है।',
    review: 'draft',
  },
  'quote.doc.options_added': {
    en: 'The fee you choose is added to the total.',
    hi: 'आपकी चुनी फ़ीस कुल रकम में जुड़ती है।',
    review: 'draft',
  },
  'quote.doc.option_line': {
    en: 'Fee {fee}, GST {tax}',
    hi: 'फ़ीस {fee}, GST {tax}',
    review: 'draft',
  },
  'quote.doc.scope': { en: 'Scope', hi: 'काम का दायरा', review: 'draft' },
  'quote.doc.deliverables': { en: 'What you get', hi: 'आपको क्या मिलेगा', review: 'draft' },
  'quote.doc.exclusions': { en: 'Not included', hi: 'इसमें शामिल नहीं', review: 'draft' },
  'quote.doc.chosen': {
    en: 'Chosen when the quote was accepted',
    hi: 'कोटेशन स्वीकार करते समय चुना गया',
    review: 'draft',
  },
  'quote.doc.milestones_for': {
    en: 'Amounts for {option}',
    hi: '{option} के लिए रकम',
    review: 'draft',
  },
  'quote.doc.stages_depend': {
    en: 'Stage amounts depend on the fee option chosen.',
    hi: 'चरणों की रकम चुने गए फ़ीस विकल्प पर निर्भर है।',
    review: 'draft',
  },
  'quote.doc.unstaged': {
    en: '{amount} is not in any stage yet.',
    hi: '{amount} अभी किसी चरण में नहीं है।',
    review: 'draft',
  },
  'quote.doc.stages_over': {
    en: 'The milestones come to more than "{option}", so it cannot be accepted. Ask for a new version.',
    hi: 'पड़ावों की रकम "{option}" से ज़्यादा है, इसलिए इसे स्वीकार नहीं किया जा सकता। नया संस्करण माँगें।',
    review: 'draft',
  },
  'quote.doc.stages_over_total': {
    en: 'The milestones come to more than the total, so it cannot be accepted. Ask for a new version.',
    hi: 'पड़ावों की रकम कुल रकम से ज़्यादा है, इसलिए इसे स्वीकार नहीं किया जा सकता। नया संस्करण माँगें।',
    review: 'draft',
  },
  'quote.doc.to_agree': {
    en: 'Amount you will agree: {amount}',
    hi: 'आप यह रकम तय करेंगे: {amount}',
    review: 'draft',
  },
  'quote.doc.agreed_parts': {
    en: '{work} for the quote and {fee} for {option}',
    hi: 'कोटेशन के {work} और {option} के {fee}',
    review: 'draft',
  },
  'quote.doc.payment_terms': {
    en: 'Payment terms you both agreed',
    hi: 'पैसे देने की शर्तें, जो आप दोनों ने तय कीं',
    review: 'draft',
  },
  'quote.doc.terms': { en: 'Terms', hi: 'शर्तें', review: 'draft' },
  'quote.doc.shopping_empty': {
    en: 'This quote has no items to buy.',
    hi: 'इस कोटेशन में ख़रीदने का कोई सामान नहीं है।',
    review: 'draft',
  },
  'quote.doc.shopping_help': {
    en: 'Items named in this quote, with their quantity. Tatva does not sell them.',
    hi: 'इस कोटेशन में लिखा सामान और उसकी मात्रा। Tatva इसे नहीं बेचता।',
    review: 'draft',
  },
  'quote.doc.copy_link': { en: 'Copy link', hi: 'लिंक कॉपी करें', review: 'draft' },
  'quote.doc.whatsapp': { en: 'Share to WhatsApp', hi: 'WhatsApp पर भेजें', review: 'draft' },
  'quote.doc.pdf': { en: 'Get the PDF', hi: 'PDF लें', review: 'draft' },
  'quote.doc.making_pdf': { en: 'Making the PDF', hi: 'PDF बन रही है', review: 'draft' },
  'quote.compare.title': { en: 'Compare quotes', hi: 'कोटेशन की तुलना', review: 'draft' },
  'quote.compare.pick': {
    en: 'Choose two or three quotes for this project.',
    hi: 'इस प्रोजेक्ट के दो या तीन कोटेशन चुनें।',
    review: 'draft',
  },
  'quote.compare.none': {
    en: 'A second quote for this project is needed before you can compare.',
    hi: 'तुलना के लिए इस प्रोजेक्ट का दूसरा कोटेशन चाहिए।',
    review: 'draft',
  },
  'quote.compare.not_yours': {
    en: 'Only the person who received these quotes can compare them.',
    hi: 'ये कोटेशन जिन्हें मिले हैं, वही इनकी तुलना कर सकते हैं।',
    review: 'draft',
  },
  'quote.compare.first': {
    en: 'First quote chosen. The others are measured against it.',
    hi: 'पहला चुना कोटेशन। बाकी की तुलना इसी से होती है।',
    review: 'draft',
  },
  'quote.compare.max': {
    en: 'You can compare three quotes at a time.',
    hi: 'एक बार में तीन कोटेशन की तुलना कर सकते हैं।',
    review: 'draft',
  },
  'quote.compare.no_room': { en: 'Not in this quote', hi: 'इस कोटेशन में नहीं', review: 'draft' },
  'quote.compare.open': { en: 'Open this quote', hi: 'यह कोटेशन खोलें', review: 'draft' },
  'quote.compare.open_named': {
    en: 'Open this quote: {name}',
    hi: 'यह कोटेशन खोलें: {name}',
    review: 'draft',
  },
  'quote.compare.accepted_with': {
    en: 'Accepted, with {option}',
    hi: 'स्वीकार हुआ, {option} के साथ',
    review: 'draft',
  },
  'quote.compare.options_extra': {
    en: 'Fee options, added to the total',
    hi: 'फ़ीस के विकल्प, कुल रकम में जुड़ेंगे',
    review: 'draft',
  },
  'quote.compare.load_failed': {
    en: 'This quote could not be loaded. Try again.',
    hi: 'यह कोटेशन नहीं खुल सका। फिर कोशिश करें।',
    review: 'draft',
  },
});
