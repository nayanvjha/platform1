import { defineCopy } from './index';

/** A project's own page on the phone: its next step, its stages and what can be started there. */
export const JOURNEY = defineCopy({
  'journey.next': { en: 'Next', hi: 'अगला कदम', review: 'draft' },
  'journey.stage.has': { en: 'Has something', hi: 'कुछ जोड़ा गया है', review: 'draft' },
  'journey.stage.none': { en: 'Nothing yet', hi: 'अभी कुछ नहीं', review: 'draft' },
  'journey.stage.discover': { en: 'Discover', hi: 'खोजें', review: 'draft' },
  'journey.stage.create': { en: 'Create', hi: 'बनाएँ', review: 'draft' },
  'journey.stage.design': { en: 'Design', hi: 'डिज़ाइन', review: 'draft' },
  'journey.stage.specify': {
    en: 'Specify and estimate',
    hi: 'सामान और अनुमान',
    review: 'draft',
  },
  'journey.stage.execute': { en: 'Execute', hi: 'काम', review: 'draft' },
  'journey.start.title': { en: 'Start', hi: 'शुरू करें', review: 'draft' },
  'journey.start.picture': { en: 'Picture a room', hi: 'कमरे की तस्वीर बनाएँ', review: 'draft' },
  'journey.start.new_plan': { en: 'Start a plan', hi: 'नक्शा शुरू करें', review: 'draft' },
  'journey.start.open_plan': { en: 'Open the plan', hi: 'नक्शा खोलें', review: 'draft' },
  'journey.start.plans': { en: 'Open the plans', hi: 'नक्शे खोलें', review: 'draft' },
  'journey.start.board': { en: 'New board', hi: 'नया बोर्ड', review: 'draft' },
  'journey.start.ask': { en: 'Find a professional', hi: 'प्रोफ़ेशनल खोजें', review: 'draft' },
  'journey.start.offline': {
    en: 'Starting something new needs a connection.',
    hi: 'नया काम शुरू करने के लिए इंटरनेट चाहिए।',
    review: 'draft',
  },
});
