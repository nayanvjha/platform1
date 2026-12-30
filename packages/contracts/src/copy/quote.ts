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
});
