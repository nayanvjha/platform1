/*
 * AI-03: the looks and room presets now live in contracts (`looks.ts`), shared with the web. This
 * file keeps the phone's import path.
 */
export {
  LOOKS_COPY,
  allLooks,
  applyRoomPreset,
  firstLooks,
  orderLooks,
  presetBand,
  presetFor,
  roomPhrase,
  type Look,
} from '@tatva/contracts';
