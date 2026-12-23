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
  offlineSaved: 'These are your saves from last time. Connect to the internet to add them.',
  offlineCamera: 'You are offline. The photo will not be saved.',
  hint: 'Tap to add one. Press and hold to pick several.',
  addMany: (n: number) => `Add ${n}`,
  pickedMost: (n: number) => `That is the most at once: ${n}.`,
  adding: 'Adding',
  added: (n: number) => (n === 1 ? 'Added' : `Added ${n}`),
  addedSome: (n: number, of: number) => `Added ${n} of ${of}. The others are no longer available.`,
  addedBeside: (n: number, beside: number) =>
    n === 1
      ? 'Added beside the page, which is full.'
      : `Added ${n}. The page was full, so ${beside === 1 ? '1 is' : `${beside} are`} beside it.`,
  /** After any other "added" sentence. */
  beside: 'The page is full, so look beside it.',
  noneAdded: 'Nothing could be added. Try again.',
  undone: 'Taken off the moodboard',
  failed: 'This list did not load.',
  failedBody: 'Check your connection and try again.',
  search: { boards: 'Search your saves', catalogue: 'Search products' } as Partial<
    Record<string, string>
  >,
  noMatch: (words: string) => `Nothing found for "${words}".`,
  untitled: 'Untitled',
  untitledPhoto: 'Photo',
  ai: 'Made with Tatva AI',
  itemLabel: (title: string, ai: boolean, from?: string | null) =>
    `${title}${from ? `, saved from ${from}` : ''}${ai ? ', made with Tatva AI' : ''}`,
  itemHint: 'Press and hold to pick several',
  emptyAny: 'Nothing here yet.',
  empty: {
    boards: 'Nothing saved yet. Save ideas from Ideas and they appear here.',
    catalogue: 'Products show here once the catalogue has them.',
    uploads: 'Photos you add to Tatva show here. Take one with the camera above.',
    project_assets: 'Pictures from this project show here.',
  } as Partial<Record<string, string>>,
  add: 'Add',
} as const;

/** MB-03 (`mvx_moodboard_cutout`): a picture without its background. */
export const CUTOUT_WORDS = {
  cutOut: 'Cut out',
  working: 'Cutting out',
  waiting: 'Cutting out. It shows once you are online.',
  cancel: 'Cancel',
  cancelled: 'Stopped. Your picture is as it was.',
  placed: 'Cut out, on top of your picture',
  failed: 'Could not cut this one out. Try a clearer photo.',
  slow: 'This is taking longer than usual. Choose the picture again later to see it.',
  tooMany: 'You have cut out many pictures this hour. Try again later.',
  offline: 'Connect to the internet to cut this out.',
  refused: {
    not_yours: 'Only your own photos can be cut out.',
    licence: 'The maker of this product does not allow its photo to be changed.',
    too_large: 'This photo is too large to cut out.',
    not_a_picture: 'Only a photo can be cut out.',
    checking: 'This photo is still being checked. Try again in a moment.',
  },
} as const;

/** MB-05 (`mvx_moodboard_palette`): colours from a photo. */
export const PALETTE_WORDS = {
  extract: 'Colours from this photo',
  measuring: 'Measuring the colours',
  added: (n: number) =>
    `${n} colour${n === 1 ? '' : 's'} added. Colours measured from your photo. Real paint can look different.`,
  failed: 'The colours of this photo could not be measured. Try another photo.',
} as const;
