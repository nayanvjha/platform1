import { localised } from '@/lib/i18n';

/** SMC-15: the words of the polished phone and tablet canvas. */
export const POLISH_WORDS = localised({
  en: {
    tools: 'Tools',
    elements: 'Elements',
    upload: 'Upload',
    layers: 'Layers',
    edit: 'Edit',
    more: 'More options',
    moreItem: 'More for this item',
    moreItems: (n: number) => `More for these ${n} items`,
    place: 'Tap the page to place it.',
    emptyTitle: 'Start this moodboard',
    emptyBody: 'Begin with one of these, or choose a tool below.',
    addPhoto: 'Add a photo',
    addText: 'Add text',
    moveResize: 'Move or resize',
    words: 'Edit words',
    wordsField: 'Words on the moodboard',
    done: 'Done',
    up: 'Move up',
    down: 'Move down',
    left: 'Move left',
    right: 'Move right',
    larger: 'Make larger',
    smaller: 'Make smaller',
    noFrames: 'Add a frame first. Present shows one frame at a time.',
    lockedItem: 'Unlock it first.',
    loading: 'Loading the moodboard',
  },
});
