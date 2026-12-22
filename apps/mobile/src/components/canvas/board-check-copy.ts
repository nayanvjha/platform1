import { BOARD_CHECK_WORDS } from '@tatva/contracts';
import { localised } from '@/lib/i18n';

/** SMC-09: the sheet's words. The same English as the web panel, plus what only a phone says. */
export const BOARD_CHECK = localised({
  en: { ...BOARD_CHECK_WORDS, hint: 'Selects these items on the moodboard' },
});
