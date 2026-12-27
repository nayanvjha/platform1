import { defineCopy } from './index';

/**
 * The quote on the job's own screens and in the conversation. `QUOTE_WORDS` (`quote-words.ts`)
 * stays where it is: the main barrel exports it, and this namespace must stay out of the barrel.
 */
export const QUOTE = defineCopy({
  'quote.name': { en: 'Quote', review: 'draft' },
  'quote.revise': { en: 'Revise the quote', review: 'draft' },
  'quote.write': { en: 'Write the quote', review: 'draft' },
  'quote.review': { en: 'Review the quote', review: 'draft' },
  'quote.create': { en: 'Create and write the quote', review: 'draft' },
  'quote.to_review': { en: 'Quote to review', review: 'draft' },
  'quote.changed_by': { en: '{first} changed the quote', review: 'draft' },
  'quote.changed_mine': { en: 'You changed the quote', review: 'draft' },
  'quote.declined_body': { en: 'Revise the quote and send a new version.', review: 'draft' },
  'quote.version': { en: 'Quote, version {v}', review: 'draft' },
  'quote.version_scope': { en: 'Quote version {version}, {scope}', review: 'draft' },
  'quote.cancel_body': {
    en: '{first} will be told. The job and its quotes stay in your records.',
    review: 'draft',
  },
  'quote.none': { en: 'No quote yet', review: 'draft' },
  'quote.none_body': { en: '{first} has not sent a quote yet.', review: 'draft' },
  'quote.not_found': { en: 'This quote is not available', review: 'draft' },
  'quote.newer': { en: 'A newer quote arrived', review: 'draft' },
  'quote.see_newest': { en: 'See the newest quote', review: 'draft' },
  'quote.plan_changed': { en: 'Plan changed since this quote', review: 'draft' },
  'quote.for': { en: 'Quote for {title}', review: 'draft' },
  'quote.accepted': { en: 'Quote accepted', review: 'draft' },
  'quote.accepted_mine': { en: 'You accepted the quote', review: 'draft' },
  'quote.accepted_by': { en: '{first} accepted the quote', review: 'draft' },
  'quote.sent_mine': { en: 'You sent a new quote', review: 'draft' },
  'quote.sent_by': { en: '{first} sent a new quote', review: 'draft' },
  'quote.total': { en: 'Quote total', review: 'draft' },
  'quote.total_version': { en: 'Quote total, version {v}', review: 'draft' },
  'quote.start.menu': { en: 'A quote {first} can accept, kept with this chat', review: 'draft' },
  'quote.start.intro': {
    en: 'For {name}. Nothing is shown until you send the first quote.',
    review: 'draft',
  },
  'quote.activity_empty': {
    en: 'Quotes, milestones, snags and handover appear here as they happen.',
    review: 'draft',
  },
});
