// The words of the picture and suggested product reviews, outside the 'use client' files: a server
// page cannot read a value of a client file, so its header would have no title.

/** AI-11 (FR-4) single-picture rating words. */
export const PICTURE_COPY = {
  title: 'Rate pictures',
  loading: 'Loading the next picture.',
  empty: 'This round has no pictures to rate.',
  emptyLine: 'Pictures appear when a run stored its output. Fake runs store none.',
  failed: "We couldn't load the next picture. Try again.",
  saveFailed: "We couldn't save this rating. Nothing was saved. Try again.",
  retry: 'Try again',
  input: 'Room photo',
  noInput: 'The room photo is not available.',
  output: 'Tatva AI concept, not measured',
  left: (n: number) => `${n} ${n === 1 ? 'picture' : 'pictures'} left for you`,
  quality: 'How good is this picture?',
  style: 'Which style is this?',
  flags: 'What is wrong with the room? (optional)',
  incomplete: 'Choose a score, and a style where it is asked.',
  keys: 'Keys: 1 to 5 for the score, Enter to save.',
  next: 'Save and next',
  saving: 'Saving',
  done: 'You have rated every picture of this round.',
  compare: 'Open the model comparison',
} as const;

/** AI-09 (AC-5) suggested product review words. */
export const MATCH_COPY = {
  title: 'Suggested products',
  intro:
    'Products that Shop the look suggested for a Tatva AI concept. Say if each one is similar in style or material. The member is never named here.',
  loading: 'Loading the next suggested product.',
  empty: 'No suggested products yet',
  emptyLine: 'They appear here after members open Shop the look on a concept.',
  done: 'You have reviewed every suggested product.',
  failed: "We couldn't load the suggested products. Try again.",
  saveFailed: "We couldn't save this answer. Nothing was saved. Try again.",
  gone: 'This suggestion is no longer there. The next one is shown.',
  retry: 'Try again',
  question: 'Is this product similar in style or material to the concept?',
  yes: 'Yes, similar',
  no: 'No, not similar',
  noPicture:
    'The concept picture is private and is not open to you. Judge from the style and materials below.',
  showPicture: 'Show the concept picture',
  hidePicture: 'Hide the concept picture',
  pictureFailed: "We couldn't open the picture. Try again.",
  pictureAlt: 'Tatva AI concept, not measured',
  notRecorded: 'Not recorded',
  left: (n: number) => `${n} ${n === 1 ? 'product' : 'products'} left for you`,
  noAnswers: 'No answers yet',
} as const;
