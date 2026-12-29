/*
 * AI-05 (`mvx_ai_object_edit`): "Edit one object" in a finished picture. The verbs, the words sent,
 * the lock rule and every line a member reads, shared by the phone, the web and the server, so one
 * press means the same everywhere. Nothing here calls a model.
 */

import type { EditKind, EditRegionRequest, MaskSelection, WorkspaceSegment } from './workspace';
import { CatalogueCategory } from './catalogue';
import {
  CATALOGUE_CATEGORY_LABEL,
  CATALOGUE_MATERIAL_LABEL,
  type CatalogueCard,
} from './catalogue-browse';
import { shopCategoryOf, type ElementLock } from './workspace-rr';

export const OBJECT_VERBS = [
  'remove',
  'replace',
  'material',
  'colour',
] as const satisfies readonly EditKind[];
export type ObjectVerb = (typeof OBJECT_VERBS)[number];
/** FR-2: how long the words for one change may be. */
export const OBJECT_WORDS_MAX = 200;
/** FR-6: how many edits may follow one another before a new version is started. */
export const EDIT_CHAIN_MAX = 20;
/** `INVALID_STATE` reasons of `POST .../edits` while `mvx_ai_object_edit` is on. */
export const EDIT_LOCKED_REASON = 'locked_part';
/** The whole picture while a part of it is locked. */
export const EDIT_LOCKED_WHOLE_REASON = 'locked_whole';
/** The light, while the lighting is locked (surface edits and the chat answer it too). */
export const EDIT_LOCKED_LIGHT_REASON = 'locked_light';
export const EDIT_CHAIN_REASON = 'edit_chain_full';

export const OBJECT_EDIT_COPY = {
  title: 'Edit one object',
  intro: 'Tap the object you want to change, or type its name.',
  find: 'Find objects',
  findNote: 'Finding objects uses none of your edits.',
  finding: 'Finding objects',
  listLabel: 'Objects found in this picture',
  noneFound: 'We found no objects here. Mark the part you want to change.',
  nameLabel: 'Name of the object',
  namePlaceholder: 'For example, sofa',
  choose: 'Choose',
  notFound: 'We could not find that in this picture. Pick from the list, or mark it.',
  marked: 'The area you marked',
  verbs: {
    remove: 'Remove',
    replace: 'Replace with',
    material: 'Change material',
    colour: 'Change colour',
  } satisfies Record<ObjectVerb, string>,
  words: {
    remove: '',
    replace: 'What should be there instead?',
    material: 'Which material?',
    colour: 'Which colour?',
  } satisfies Record<ObjectVerb, string>,
  examples: {
    remove: '',
    replace: 'For example, dark green velvet sofa',
    material: 'For example, light oak',
    colour: 'For example, deep olive',
  } satisfies Record<ObjectVerb, string>,
  photo: 'Use one of your reference photos',
  noPhoto: 'No photo',
  products: 'Choose a listed product',
  /** The maker's photo is theirs, so it is never sent; the words are, and they can be changed. */
  productsNote:
    'We put its name and material in your words. Its photo is not sent to Tatva AI, so the result will look similar, not be that exact product.',
  productSearch: 'Search products',
  productFind: 'Search',
  productsLoading: 'Loading products',
  productsNone: 'No listed products match. Try another word, or type what you want.',
  /** The same while search is not on: there is no other word to try. */
  productsNoneHere: 'No listed products for this yet. Type what you want instead.',
  productsFailed: 'Products could not load. Try again.',
  productsOffline: 'You are offline. You can still type what you want.',
  productsMore: 'Show more',
  productPicked: (name: string) => `Your words now ask for something like "${name}".`,
  preview: 'Preview',
  previewing: 'Making your preview',
  previewNote: 'You see it first. Nothing changes until you press Apply.',
  chooseObject: 'Choose an object first.',
  chooseWords: 'Say what you want first.',
  apply: 'Apply',
  discard: 'Discard',
  tryAgain: 'Try again',
  applied: 'Applied. This is now your design.',
  more: 'More ways to change this picture',
  undo: 'Undo',
  redo: 'Redo',
  undone: 'Your previous picture is back. Nothing was deleted.',
  redone: 'Your edit is back.',
  close: 'Close',
  cancel: 'Cancel',
  locked: 'You chose to keep this part. Take it out of your kept parts to change it.',
  lockedWhole:
    'You chose to keep a part of this picture, so the whole picture cannot be changed. Mark a smaller area, or take that part out of your kept parts first.',
  lockedLight:
    'You chose to keep the lighting. Take it out of your kept parts to change the light.',
  chainFull: 'You have made 20 edits in a row. Start a new version from this one to carry on.',
  startNew: 'Start a new version from this one',
  failed: 'The edit did not work. No edit was used. Try again.',
  lost: 'We did not get an answer. Press Try again: it is the same edit, so it is never counted twice.',
  offline: 'You are offline. Editing needs a connection.',
  notSetUp: 'Editing with Tatva AI is not set up yet.',
  noFind: 'Finding objects is not set up. Mark the part you want to change.',
  busy: 'Another edit is being made. Wait for it to finish.',
  cost: 'This uses 1 edit.',
  label: 'Tatva AI concept, not measured',
} as const;

/**
 * FR-2 ("Replace with"): a listed product as the words of the change: its name and what it is made
 * of. The maker's name is left out, because the picture is never that maker's product.
 */
export function productWords(card: Pick<CatalogueCard, 'name' | 'materials'>): string {
  const made = card.materials.slice(0, 2).map((m) => CATALOGUE_MATERIAL_LABEL[m].toLowerCase());
  const words = made.length ? `${card.name}, in ${made.join(' and ')}` : card.name;
  return words.slice(0, OBJECT_WORDS_MAX).trim();
}

/** The kind of product a found object is, so the list opens on sofas for a sofa; null shows all. */
export const productCategoryOf = (label: string | null): CatalogueCategory | null =>
  label
    ? shopCategoryOf(
        label,
        CatalogueCategory.options.map((category) => ({
          category,
          label: CATALOGUE_CATEGORY_LABEL[category],
        })),
      )
    : null;

const clean = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N} ]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const singular = (w: string) =>
  w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w;
const words = (s: string) => clean(s).split(' ').filter(Boolean).map(singular);

/** What each named lock covers, in the words objects are found by. */
const LOCK_WORDS: Record<string, readonly string[]> = {
  sofa: ['sofa', 'couch', 'settee', 'sectional'],
  bed: ['bed', 'headboard', 'mattress'],
  flooring: ['floor', 'flooring'],
  walls: ['wall', 'wallpaper'],
  ceiling: ['ceiling'],
  curtains: ['curtain', 'blind', 'drape'],
  lighting: ['lamp', 'light', 'lighting', 'chandelier', 'pendant', 'sconce'],
  rug: ['rug', 'carpet', 'dhurrie', 'durrie'],
  storage: [
    'storage',
    'wardrobe',
    'cabinet',
    'cupboard',
    'shelf',
    'shelve',
    'bookshelf',
    'bookshelve',
    'bookcase',
    'dresser',
    'drawer',
    'sideboard',
    'unit',
  ],
  table: ['table', 'desk'],
  chairs: ['chair', 'armchair', 'stool'],
  decor: ['decor', 'art', 'painting', 'frame', 'plant', 'vase', 'cushion', 'mirror'],
};

/** FR-5: the lock a found object falls under, or null. "table lamp" is a lamp, "bedside table" a table. */
export function lockFor(
  label: string,
  locks: readonly Pick<ElementLock, 'element'>[],
): string | null {
  const said = words(label);
  const head = said.at(-1);
  if (!head) return null;
  const hit = locks.find((l) => {
    const named = LOCK_WORDS[clean(l.element)];
    if (named) return named.includes(head);
    // The member's own words: "red armchair" locks the object found as "armchair".
    return words(l.element).at(-1) === head;
  });
  return hit?.element ?? null;
}

/** FR-5: whether the light of the room is locked. A lock on one lamp ("wall light") is not. */
export const locksLight = (locks: readonly Pick<ElementLock, 'element'>[]): boolean =>
  locks.some((l) => ['lighting', 'light', 'lights'].includes(clean(l.element)));

/** FR-1: the found object a typed name means: the same words, else the only one sharing its noun. */
export function findObject(
  name: string,
  objects: readonly Pick<WorkspaceSegment, 'label'>[],
): string | null {
  const said = words(name);
  if (said.length === 0) return null;
  const same = objects.find((o) => words(o.label).join(' ') === said.join(' '));
  if (same) return same.label;
  const near = objects.filter((o) => {
    const l = words(o.label);
    return l.every((w) => said.includes(w)) || said.every((w) => l.includes(w));
  });
  return near.length === 1 ? near[0]!.label : null;
}

/** "sofa" as "Sofa", for the chip and the lists. */
export const objectName = (label: string) => {
  const l = clean(label);
  // The reading says "tv unit"; TV is written in capitals wherever it stands.
  return (l.charAt(0).toUpperCase() + l.slice(1)).replace(/\btv\b/gi, 'TV');
};

export interface ObjectEditDraft {
  verb: ObjectVerb | null;
  words: string;
  /** The found object, or null when the member marked the area. */
  label: string | null;
  selection: MaskSelection | null;
  referenceId: string | null;
}
export const EMPTY_OBJECT_DRAFT: ObjectEditDraft = {
  verb: null,
  words: '',
  label: null,
  selection: null,
  referenceId: null,
};

/** What is still missing, in the order the screen asks for it; null when the press can go. */
export function objectEditMissing(d: ObjectEditDraft): string | null {
  if (!d.selection) return OBJECT_EDIT_COPY.chooseObject;
  if (!d.verb) return OBJECT_EDIT_COPY.chooseWords;
  if (d.verb === 'remove') return null;
  if (d.verb === 'replace' && d.referenceId) return null;
  return d.words.trim() === '' ? OBJECT_EDIT_COPY.chooseWords : null;
}

/** One change in one line, as the confirm card, the result and the instruction say it. */
export function objectEditLine(d: Pick<ObjectEditDraft, 'verb' | 'words' | 'label'>): string {
  const thing = d.label ? clean(d.label) : 'marked object';
  const said = d.words.trim().slice(0, OBJECT_WORDS_MAX);
  switch (d.verb) {
    case 'remove':
      return `Remove the ${thing}`;
    case 'replace':
      return said
        ? `Replace the ${thing} with ${said}`
        : `Replace the ${thing} with the one in the reference photo`;
    case 'material':
      return `Change the material of the ${thing} to ${said}`;
    case 'colour':
      return `Change the colour of the ${thing} to ${said}`;
    default:
      return '';
  }
}

/** FR-7: "Object removed: sofa" for a removal, the change itself for the others. */
export const objectEditDone = (d: Pick<ObjectEditDraft, 'verb' | 'words' | 'label'>) =>
  d.verb === 'remove' ? `Object removed${d.label ? `: ${clean(d.label)}` : ''}` : objectEditLine(d);

/** The one body of a press, or null while something is missing. */
export function objectEditBody(
  d: ObjectEditDraft,
  press: { base_version_id: string; nonce: string },
): EditRegionRequest | null {
  if (objectEditMissing(d) || !d.verb || !d.selection) return null;
  return {
    ...press,
    kind: d.verb,
    instruction: objectEditLine(d),
    selection: d.selection,
    preview: true,
    ...(d.verb === 'replace' && d.referenceId ? { reference_ids: [d.referenceId] } : {}),
  };
}

/** Whether two presses ask for the very same edit, whatever their keys. */
export const sameObjectEdit = (a: EditRegionRequest, b: EditRegionRequest) =>
  JSON.stringify({ ...a, nonce: '' }) === JSON.stringify({ ...b, nonce: '' });

/** The refusals this switch adds, in plain words; null for any other. */
export function objectEditRefusal(r: {
  code: string;
  details: Record<string, unknown>;
}): { text: string; chainFull: boolean } | null {
  if (r.code !== 'INVALID_STATE') return null;
  if (r.details.reason === EDIT_LOCKED_REASON)
    return { text: OBJECT_EDIT_COPY.locked, chainFull: false };
  if (r.details.reason === EDIT_LOCKED_WHOLE_REASON)
    return { text: OBJECT_EDIT_COPY.lockedWhole, chainFull: false };
  if (r.details.reason === EDIT_LOCKED_LIGHT_REASON)
    return { text: OBJECT_EDIT_COPY.lockedLight, chainFull: false };
  if (r.details.reason === EDIT_CHAIN_REASON)
    return { text: OBJECT_EDIT_COPY.chainFull, chainFull: true };
  return null;
}

/**
 * Whether a paid press may have been taken although no clear answer came back: no connection, or a
 * server fault. The key of such a press is kept and sent again, so the server answers the same run.
 * The gateway's own 503 refusals are clear answers: nothing ran.
 */
export const answerLost = (r: { status: number; code: string }) =>
  r.status === 0 || (r.status >= 500 && !/^AI_/.test(r.code));
