import { catalogued, t } from '@/lib/t';

/**
 * Design parity P1.7 (054 to 056): the words of the chat's "Working on" chip and the per-reply
 * change list. Every line is filled only from what the Tatva AI turn already returns (its intent,
 * its planned changes, what it keeps, and the version an edit made). No em dashes.
 */
export const CHAT_DIFF = catalogued({
  workingOnPart: (name: string) => t('ai.chat.working_on_part', { name }),
  workingOnSelection: 'ai.chat.working_on_selection',
  workingOnDesigns: 'ai.chat.working_on_designs',
  workingOnChange: 'ai.chat.working_on_change',
  willChange: (n: number) => t('ai.chat.will_change', { n }),
  staysSame: (n: number) => t('ai.chat.stays_same', { n }),
  applied: 'ai.chat.applied',
  designs: 'ai.chat.designs',
  making: 'ai.chat.making',
  saved: 'ai.chat.saved',
  notMade: 'ai.chat.not_made',
  newVersion: (n: number) => t('ai.chat.new_version', { n }),
  newTag: 'ai.chat.new_tag',
  show: (what: string) => t('ai.chat.show', { what }),
  hide: (what: string) => t('ai.chat.hide', { what }),
  itemApplied: (item: string) => t('ai.chat.item_applied', { item }),
});
