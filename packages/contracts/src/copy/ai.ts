import { defineCopy } from './index';

/**
 * Tatva AI's chat: the "Working on" chip and the list of changes under each reply; and a Design
 * Library picture used as a reference.
 */
export const AI = defineCopy({
  'ai.chat.working_on_part': { en: 'Working on: the {name}', review: 'draft' },
  'ai.chat.working_on_selection': { en: 'Working on: your selection', review: 'draft' },
  'ai.chat.working_on_designs': { en: 'Working on: new designs', review: 'draft' },
  'ai.chat.working_on_change': { en: 'Working on: your change', review: 'draft' },
  'ai.chat.will_change': { en: 'Will change, {n}', review: 'draft' },
  'ai.chat.stays_same': { en: 'Stays the same, {n}', review: 'draft' },
  'ai.chat.applied': { en: 'Applied', review: 'draft' },
  'ai.chat.designs': { en: 'New designs made', review: 'draft' },
  'ai.chat.making': { en: 'Being made', review: 'draft' },
  'ai.chat.saved': { en: 'Saved, not made yet', review: 'draft' },
  'ai.chat.not_made': { en: 'Not made', review: 'draft' },
  'ai.chat.new_version': { en: 'New version {n}', review: 'draft' },
  'ai.chat.new_tag': { en: 'New', review: 'draft' },
  'ai.chat.show': { en: 'Show {what}', review: 'draft' },
  'ai.chat.hide': { en: 'Hide {what}', review: 'draft' },
  'ai.chat.item_applied': { en: '{item}, applied', review: 'draft' },
  // A Design Library picture as a reference in the room designer.
  'ai.library.open': { en: 'Use in Tatva AI', hi: 'Tatva AI में इस्तेमाल करें', review: 'draft' },
  'ai.library.from': {
    en: 'From the Design Library: {title}',
    hi: 'डिज़ाइन लाइब्रेरी से: {title}',
    review: 'draft',
  },
  'ai.library.photo_first': {
    en: 'Add a photo of your room first. You can use this picture in the Look step.',
    hi: 'पहले अपने कमरे की फ़ोटो जोड़ें। यह तस्वीर आप लुक वाले चरण में इस्तेमाल कर सकते हैं।',
    review: 'draft',
  },
  'ai.library.help': {
    en: 'Tatva AI takes the look of this picture, not the exact room. Your design will be your own.',
    hi: 'Tatva AI इस तस्वीर का लुक लेता है, हूबहू कमरा नहीं। आपका डिज़ाइन आपका अपना होगा।',
    review: 'draft',
  },
  'ai.library.add': { en: 'Use this picture', hi: 'यह तस्वीर इस्तेमाल करें', review: 'draft' },
  'ai.library.refused': {
    en: 'This library picture cannot be used in Tatva AI.',
    hi: 'लाइब्रेरी की यह तस्वीर Tatva AI में इस्तेमाल नहीं हो सकती।',
    review: 'draft',
  },
  'ai.library.withdrawn': {
    en: 'A Design Library picture in this design can no longer be used in Tatva AI. Remove it to go on.',
    hi: 'इस डिज़ाइन में डिज़ाइन लाइब्रेरी की एक तस्वीर अब Tatva AI में इस्तेमाल नहीं हो सकती। आगे बढ़ने के लिए उसे हटाएँ।',
    review: 'draft',
  },
});
