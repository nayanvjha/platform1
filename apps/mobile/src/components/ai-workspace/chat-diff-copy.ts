import { localised } from '@/lib/i18n';

/**
 * Design parity P1.7 (054 to 056): the words of the chat's "Working on" chip and the per-reply
 * change list. Every line is filled only from what the Tatva AI turn already returns (its intent,
 * its planned changes, what it keeps, and the version an edit made). No em dashes.
 */
export const CHAT_DIFF = localised({
  en: {
    workingOnPart: (name: string) => `Working on: the ${name}`,
    workingOnSelection: 'Working on: your selection',
    workingOnDesigns: 'Working on: new designs',
    workingOnChange: 'Working on: your change',
    willChange: (n: number) => `Will change, ${n}`,
    staysSame: (n: number) => `Stays the same, ${n}`,
    applied: 'Applied',
    designs: 'New designs made',
    making: 'Being made',
    saved: 'Saved, not made yet',
    notMade: 'Not made',
    newVersion: (n: number) => `New version ${n}`,
    newTag: 'New',
    show: (what: string) => `Show ${what}`,
    hide: (what: string) => `Hide ${what}`,
    itemApplied: (item: string) => `${item}, applied`,
  },
});
