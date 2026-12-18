/** MB-04 (`mvx_moodboard_editing`): words for the phone editing aids. English now (UX-09 keys later). */
export const EDITING_WORDS = {
  locked: 'Locked. Choose Unlock in the item menu to move it.',
  fitted: 'Everything fits the screen',
  snapOn: 'Snap on',
  snapOff: 'Snap off',
} as const;

/** MB-03 (`mvx_moodboard_imports`): the Add sheet. */
export const IMPORT_WORDS = {
  title: 'Add to the moodboard',
  camera: 'Take a photo',
  cameraDenied: 'Allow the camera in Settings to take a photo. Your gallery still works.',
  openSettings: 'Open settings',
  offline: 'Connect to the internet to add things.',
  hint: 'Tap to add one. Press and hold to pick several.',
  addMany: (n: number) => `Add ${n}`,
  adding: 'Adding',
  added: (n: number) => (n === 1 ? 'Added' : `${n} added`),
  noneAdded: 'Nothing could be added. Try again.',
  failed: 'This list did not load. Try again later.',
  untitled: 'Untitled',
  ai: 'Made with Tatva AI',
  itemLabel: (title: string, ai: boolean) => `${title}${ai ? ', made with Tatva AI' : ''}`,
  itemHint: 'Press and hold to pick several',
  emptyAny: 'Nothing here yet.',
  empty: {
    boards: 'Ideas you save to your boards show here.',
    catalogue: 'Products show here once the catalogue has them.',
    uploads: 'Photos you add to Tatva show here. Take one with the camera above.',
    project_assets: 'Pictures from this project show here.',
  } as Partial<Record<string, string>>,
  add: 'Add',
} as const;

/** MB-05 (`mvx_moodboard_palette`): colours from a photo. */
export const PALETTE_WORDS = {
  extract: 'Colours from this photo',
  measuring: 'Measuring the colours',
  added: (n: number) =>
    `${n} colour${n === 1 ? '' : 's'} added. Colours measured from your photo. Real paint can look different.`,
  failed: 'The colours of this photo could not be measured. Try another photo.',
} as const;
