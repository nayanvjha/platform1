import { SHARE_LINK_GONE_TEXT } from '@tatva/contracts';

/**
 * EC-018 words for a shared room design and a home project's people and checklist. Plain words;
 * every failed open says the same thing (spec 7.6, 12.11 rule 2).
 */
export const ROOM_SHARE_COPY = {
  loading: 'Opening the design',
  gone: `${SHARE_LINK_GONE_TEXT}.`,
  gone_help: 'Ask the person who sent it for a new link.',
  sign_in_needed: 'Sign in to Tatva to see the design sent to you.',
  sign_in: 'Sign in',
  banner: 'Shared with you to look at. You cannot change it.',
  version: (n: number) => `Version ${n}`,
  style: (name: string) => `Style: ${name}`,
  before: 'Before: their photo',
  after: 'After',
  photo: 'Their photo',
  made_with_ai: 'Made with Tatva AI',
  ai_note:
    'An idea made with Tatva AI from a photo. It is not a measured drawing or a plan to build from.',
  chosen: 'The owner has given this version their approval',
  failed: 'The design could not be loaded. Try again.',
  try_again: 'Try again',
  make_own: 'Make your own on Tatva',
} as const;

export const TEAM_COPY = {
  open: 'People and checklist',
  close: 'Hide people and checklist',
  loading: 'Loading people and checklist',
  people: 'People on this project',
  owner: 'Owner',
  you: 'You',
  role: {
    owner: 'Owner',
    editor: 'Can edit',
    commenter: 'Can comment',
    viewer: 'Can view',
    professional: 'Professional',
  },
  invited: 'Invited, not joined yet',
  number_ending: (last4: string) => `Number ending ${last4}`,
  someone: 'Tatva member',
  on_plans: (titles: string[]) => `On: ${titles.join(', ')}`,
  people_help:
    "Invite people from a plan's Share button. Each person sees only the plans they are on.",
  checklist: 'Checklist',
  checklist_empty: 'No steps yet. Add the things to do, who does them and a date if you have one.',
  step_title: 'Step',
  step_who: 'Who does it (optional)',
  step_date: 'Date (optional)',
  add: 'Add step',
  adding: 'Adding step',
  done: 'Done',
  undo: 'Not done',
  remove: 'Remove',
  due: (d: string) => `By ${d}`,
  done_by: (name: string | null, d: string) => (name ? `Done by ${name} on ${d}` : `Done on ${d}`),
  no_date_note: 'Tatva never sets dates for you. Only the dates you type are shown.',
  archived: 'This project is archived. Restore it to change the checklist.',
  bad_who: 'Write a name or a role, not a phone number.',
  blocked: 'Remove phone numbers and links from the step.',
  limit: 'This checklist has the most steps it can have.',
  failed: 'Something went wrong. Try again.',
} as const;

/** PT-05 (PROPOSED): a moodboard's view-only invite link on the web. */
export const BOARD_INVITE_COPY = {
  title: 'A moodboard shared with you',
  body: 'Open it in the Tatva app to look at the board. You can view it, and its owner can stop the link at any time.',
  open: 'Open in the Tatva app',
  help: 'Nothing opens? Open this link on the phone that has the Tatva app, and sign in there first.',
} as const;

/** PT-05 FR-6: the board itself, opened from its link. PROPOSED until the OD-12 wording is approved. */
export const BOARD_LINK_COPY = {
  lede: (expires: string) =>
    `Shared with you to look at. This link works until ${new Date(expires).toLocaleDateString(
      'en-IN',
      { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' },
    )}, unless the person who shared it stops it sooner.`,
  empty: 'This board is empty for now.',
  by: (name: string) => `By ${name}`,
  join: 'Want to follow this board? Open it in the Tatva app and sign in.',
  label: {
    made_with_ai: 'Made with Tatva AI',
    sample: 'Sample',
    product_photo: 'Product photo',
  },
} as const;
