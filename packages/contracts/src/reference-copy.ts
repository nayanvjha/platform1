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
  useMoodboard: 'Redesign my room with this moodboard',
  fromMoodboard: 'Pictures from your moodboard',
  moodboardHelp:
    'Tatva AI takes up to three of the largest pictures. You can change or remove any of them.',
  addMoodboard: 'Use these pictures',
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
