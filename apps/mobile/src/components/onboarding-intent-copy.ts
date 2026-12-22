import type { OnboardingIntent, OnboardingRoom } from '@tatva/contracts';
import { SHELL } from '@/components/nav/shell-copy';
import { localised } from '@/lib/i18n';

/**
 * UX-05 words. The six intents read the Create sheet's own titles, never a second list. Hindi is a
 * draft, shown only with the preview Language row (as the shell words are).
 */
export const INTENT_COPY = localised({
  en: {
    title: 'What would you like to do first?',
    justLooking: 'Just looking',
    details: 'Add details (optional)',
    hideDetails: 'Hide details',
    city: 'City',
    pincode: 'Pincode',
    pincodeBad: 'Enter a 6 digit pincode, or leave it empty.',
    room: 'Room to start with',
    budget: 'Budget feel',
    notSure: 'Not sure',
    continue: 'Continue',
    save: 'Save',
    offline: "You're offline. Connect to continue. Your answers are kept.",
    choose: 'Choose one to continue.',
    setting: 'Setting up your project',
    failed: 'Could not set up your project. Your answers are saved here. Try again.',
    loadFailed: 'Could not load your answers. Try again.',
    accountRow: 'Change my interests and goals',
    rooms: {
      living: 'Living room',
      bedroom: 'Bedroom',
      kitchen: 'Kitchen',
      bathroom: 'Bathroom',
      whole_home: 'Whole home',
    } satisfies Record<OnboardingRoom, string>,
  },
  hi: {
    title: 'आप सबसे पहले क्या करना चाहेंगे?',
    justLooking: 'बस देख रहे हैं',
    details: 'विवरण जोड़ें (वैकल्पिक)',
    continue: 'आगे बढ़ें',
  },
});

export const BUDGET_UNSET = 'not_sure';

/** The words for one intent, read inside render. */
export function intentTitle(intent: OnboardingIntent): string {
  switch (intent) {
    case 'just_looking':
      return INTENT_COPY.justLooking;
    case 'start_project':
      return SHELL.choices.startProject.title;
    default:
      return SHELL.choices[intent].title;
  }
}
