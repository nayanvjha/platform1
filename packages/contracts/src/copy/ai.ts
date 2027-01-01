import { defineCopy } from './index';

/** Tatva AI's chat: the "Working on" chip and the list of changes under each reply. */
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
});
