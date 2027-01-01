import { DESIGNER_SENTENCE_MAX } from './designer-flow';
import type { MoodboardProductItem } from './moodboard-products';

/** AI-07 (`mvx_ai_references`): the words for references, the same on the phone and the web. */
export const REFERENCE_COPY = {
  title: 'Add a look you like',
  empty: 'Optional. Add a photo of a look you like.',
  taking: 'Taking',
  edit: 'Change the words',
  editHelp: 'Separate each one with a comma.',
  save: 'Save',
  cancel: 'Cancel',
  readFailed: 'We could not read this one, so it will not be used. Try again or remove it.',
  refused: 'Choose a photo of a room or a material.',
  rights: 'The owner has not allowed this image as a reference.',
  roleTaken: 'You already have a picture for that part. Choose another part.',
  wordsNotUsable: 'Use plain words, like warm timber or white walls.',
  offline: 'You are offline. References need a connection.',
  notCopied: 'This was too close to your reference photo. Try again for an original design.',
  basedOn: 'Based on',
  openSource: (role: string) => `${role}. Open where this came from`,
  useLook: 'Use this look',
  useLibrary: 'Use in Tatva AI',
  fromLibrary: (title: string) => `From the Design Library: ${title}`,
  libraryFirst: 'Add a photo of your room first. You can use this picture in the Look step.',
  libraryHelp:
    'Tatva AI takes the look of this picture, not the exact room. Your design will be your own.',
  addLibrary: 'Use this picture',
  libraryRefused: 'This library picture cannot be used in Tatva AI.',
  useMoodboard: 'Redesign my room with this moodboard',
  fromMoodboard: 'Pictures from your moodboard',
  moodboardHelp:
    'Tatva AI takes up to three of the largest pictures. You can change or remove any of them.',
  addMoodboard: 'Use these pictures',
  /** FR-3: the listed products on the moodboard, asked for in the design's own sentence. */
  pieces: 'Furniture on your moodboard',
  piecesHelp:
    'Their names go into your sentence, where you can change them. Their photos are not sent to Tatva AI, so the design will show similar pieces, not these exact ones.',
  usePieces: 'Use these furniture pieces',
  piecesAdded: 'These pieces are in your sentence.',
  piecesSome: (used: number, total: number) =>
    `${used} of ${total} pieces are in your sentence. The rest did not fit.`,
  piecesNoRoom: 'Your sentence is full. Make it shorter to add these pieces.',
  piecesFailed: 'The furniture on your moodboard could not load.',
  piecesRetry: 'Try again',
  moodboardNone: 'This moodboard has no picture that can be used here. Add your own photos to it.',
} as const;

/** The new refusals in plain words, by the rule or reason the server names; null for the others. */
export function referenceRuleLine(r: {
  code: string;
  details: Record<string, unknown>;
}): string | null {
  const issues = r.details.issues;
  const rule = Array.isArray(issues)
    ? (issues[0] as { rule?: unknown } | undefined)?.rule
    : r.details.reason;
  switch (rule) {
    case 'reference_rights':
      return REFERENCE_COPY.rights;
    case 'role_taken':
      return REFERENCE_COPY.roleTaken;
    case 'not_usable':
      return REFERENCE_COPY.wordsNotUsable;
    case 'no_usable_picture':
      return REFERENCE_COPY.moodboardNone;
    default:
      return null;
  }
}

const PIECES_START = 'With ';

/** The names of the listed products still on the moodboard, each once, in the board's order. */
export const moodboardPieces = (
  items: readonly Pick<MoodboardProductItem, 'name' | 'status'>[],
): string[] =>
  [...new Set(items.filter((i) => i.status === 'active').map((i) => i.name.trim()))].filter(
    (name) => name !== '',
  );

const has = (sentence: string, name: string) => sentence.toLowerCase().includes(name.toLowerCase());

/** How many of these pieces the sentence already asks for. */
export const piecesIn = (sentence: string, names: readonly string[]): number =>
  names.filter((n) => has(sentence, n)).length;

/**
 * FR-3 "Use these furniture pieces": the sentence with the pieces it does not name yet added at its
 * end. Only whole names go in, up to the sentence's limit, and the member's own words are kept.
 */
export function withPieces(sentence: string, names: readonly string[]): string {
  const own = sentence.trim();
  const lead = own === '' ? '' : /[.!?]$/.test(own) ? `${own} ` : `${own}. `;
  let added = '';
  for (const name of names) {
    if (has(own, name)) continue;
    const next = added ? `${added}, ${name}` : `${PIECES_START}${name}`;
    if ((lead + next).length <= DESIGNER_SENTENCE_MAX) added = next;
  }
  return added ? lead + added : sentence;
}
