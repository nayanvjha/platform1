import { CANVAS_EDIT_WORDS } from '@tatva/contracts';
import { localised } from '@/lib/i18n';

/** SMC-04: the same English as the web, plus what only a phone says. */
export const CANVAS_EDIT = localised({
  en: {
    ...CANVAS_EDIT_WORDS,
    cropPicture: 'The photo you are cropping',
    notOpened: 'This picture could not be opened',
    notOpenedWhy: 'Check your connection and try again.',
    copy: 'Copy',
    paste: 'Paste',
    window: (w: number, h: number) =>
      `Crop window, ${Math.round(w * 100)}% wide and ${Math.round(h * 100)}% high`,
    corners: ['Top left', 'Top right', 'Bottom right', 'Bottom left'],
    nudges: { left: 'Move left', up: 'Move up', down: 'Move down', right: 'Move right' },
    smaller: 'Smaller window',
    larger: 'Larger window',
    less: 'Less opacity',
    more: 'More opacity',
  },
});
