import type { Failed, KeptState, Shut } from '@/lib/bedroom';

/** Every word of the phone's bedroom page. The words it shares with the website are `bedroom`'s. */
export const ROOM = {
  title: 'Bedroom',
  opening: 'Opening your room',
  startTitle: 'Plan your bedroom',
  startLede: 'Two sizes are enough to see what fits and what it could cost.',
  size: 'How big is it?',
  width: 'Width',
  length: 'Length',
  feet: (wall: string) => `${wall}, feet`,
  inches: (wall: string) => `${wall}, inches`,
  where: 'Where are the door and the window?',
  whereNoSize: 'Add both sizes and the room is drawn here. You can also leave this to Tatva.',
  whereHelp:
    'Pick the wall for each. Tatva puts it where it usually is on that wall, and assumes what you leave out.',
  door: 'Door',
  window: 'Window',
  wall: { top: 'Top wall', right: 'Right wall', bottom: 'Bottom wall', left: 'Left wall' },
  needs: 'What should it have?',
  budget: 'What would you like to spend?',
  noBudget: 'I am not sure yet',
  make: 'Make my plan',
  making: 'Making your plan',
  plan: 'Plan',
  threeD: '3D',
  look: 'Look',
  picture: 'Picture',
  planLabel: (n: number) => `Your room from above, version ${n}`,
  drawnFrom: (n: number) => `Version ${n}, drawn from the sizes you gave.`,
  edited:
    'This plan was also changed in Plan Studio. That version stays in the plan’s history; a change here starts from the room you see.',
  gst: 'GST included',
  madeOf: 'What it is made of',
  gstAt: (percent: number) => `GST at ${percent}%`,
  notIn: (parts: readonly string[]) => `Not in this price: ${parts.join(', ')}.`,
  ask: 'Ask or describe a change',
  askButton: 'Ask',
  working: 'Working it out',
  otherPlans: 'Other plans for this room',
  earlier: 'Earlier versions',
  version: (n: number) => `Version ${n}`,
  tryAgain: 'Try again',
  nothingChanged: 'Nothing was changed.',
  tooNew: 'Update Tatva to see this room.',
  newRoom: 'Start a new room',
  newAskPhone: 'This one is removed from this phone.',
  newAskUnsaved: 'Your last change to this one is not kept.',
  startNew: 'Start new',
  goBack: 'Go back',
} as const;

export const WHY: Record<Failed, string> = {
  offline: 'You seem to be offline.',
  busy: 'That was a lot of changes in one minute. Wait a moment.',
  away: 'Tatva could not work this out just now.',
};

export const SHUT: Record<Shut, { title: string; body: string }> = {
  'signed-out': { title: 'Sign in to open your room', body: 'It is kept in your Tatva projects.' },
  gone: {
    title: 'This room is not here',
    body: 'It may have been deleted, or kept from another account. Your projects show what you have.',
  },
  away: {
    title: 'Your room could not be opened',
    body: 'It is safe in your projects. Try again in a moment.',
  },
  offline: { title: 'You’re offline', body: 'Connect to open this room.' },
};

export const KEEP = {
  keep: 'Keep in my projects',
  keeping: 'Keeping',
  phone: 'Kept on this phone only.',
  refused: 'Your room could not be kept in your projects just now. It is still on this phone.',
  signIn: 'Sign in to keep it in your projects',
  signInWhy: 'Sign in to keep your room in your projects.',
  signInAgain: 'Sign in',
  openProject: 'Open the project',
  keepNow: 'Keep it now',
  openNewer: 'Open the newer room',
  projects: 'Open my projects',
  says: {
    saving: 'Keeping your room',
    saved: 'Kept in your projects.',
    'not-saved': 'Your last change is not kept yet.',
    'signed-out': 'You are signed out, so your last change is not kept yet.',
    elsewhere: 'This room was changed on another device. Your last change here is not kept.',
    locked: 'This project or a part of its plan is locked, so your last change is not kept.',
    gone: 'This room is no longer in your projects.',
  } satisfies Record<KeptState, string>,
} as const;

/** What a kept room can be used for next. */
export const NEXT = {
  send: 'Send it to a professional',
  sendTitle: 'Send your room',
  quotation: 'Check a quotation',
  sent: 'Designed room',
  openSent: (version: number) => `Open the designed room, version ${version}`,
  takenBack: 'The room sent here was taken back.',
} as const;

/** Who answered in the talk about a room. */
export const LIVE = {
  limit:
    'Tatva AI has reached its limit for now, so the built-in reader answered. It does best with one change at a time, in simple words.',
  away: 'Tatva AI did not answer just now, so the built-in reader did. It does best with one change at a time, in simple words.',
  thanks: 'Thank you. Tatva AI reads your next message.',
  builtIn: 'The built-in reader answered.',
  let: 'Let Tatva AI read what I write',
  sent: 'What is sent: this room, its prices and what you wrote about it. Phone numbers and email addresses are taken out first.',
  where: 'It may be processed outside India.',
  off: 'You can turn this off any time in Account.',
} as const;

export const CHANGE = {
  lead: 'Tatva AI suggests this. Nothing has changed yet.',
  now: 'Now',
  after: 'With this change',
  nowLabel: 'Your room now, from above',
  afterLabel: 'Your room with this change, from above',
  total: (money: string) => `New total ${money}`,
  changes: 'Changes',
  notDone: 'Not done',
  stays: 'Stays the same',
  look: 'Look at this first',
  maker: 'Notes for your maker',
  ways: 'Another way to do it',
  asAsked: 'As asked',
  without: (what: string) => `Without: ${what}`,
  notNow: 'Not now',
  make: 'Make this change',
  changing: 'Changing',
} as const;

export const LOOK = {
  lede: 'These are other bedrooms. Choose a look to see its colours on your own room. Your walls and furniture stay where they are.',
  see: 'See it in my room',
  has: 'In your room now',
  seeLabel: (name: string) => `See it in my room: ${name}`,
  seen: 'Your measured room with this look',
} as const;

export const PICTURE = {
  lede: 'See this room furnished, in a realistic picture. It is for the look only: your plan keeps the sizes and the price.',
  make: 'Make the picture',
  asking: 'Asking',
  again: 'Try again',
  looking: 'Looking for your picture',
  making:
    'Tatva AI is making the picture. It takes about a minute, and you can go on with your room.',
  closed: 'Pictures of your own room are open to a few people first. The 3D view shows it now.',
  failed: 'The picture could not be made.',
  notLoaded: 'The picture did not load.',
  away: 'Tatva AI could not do this just now.',
  sent: 'What is sent: a drawing of this room and its furniture, without your name.',
  left: (n: number) => `${n} ${n === 1 ? 'picture' : 'pictures'} left for now.`,
  alt: (n: number) => `Tatva AI picture of your room, version ${n}`,
  why: {
    AI_LIMIT_REACHED: 'You have used your Tatva AI pictures for now.',
    AI_RUN_IN_PROGRESS:
      'Tatva AI is still making another picture for you. Wait for that one first.',
    NETWORK: 'You seem to be offline.',
    UNAUTHENTICATED: 'Sign in again to see pictures of your room.',
  },
} as const;

export const THREE_D = {
  drawing: 'Drawing your room in 3D',
  none: 'This room has no 3D view yet.',
  failed: 'The 3D view could not be drawn. The plan has the same sizes.',
  offline: 'Connect to see this room in 3D.',
  hint: 'Drag to turn the room.',
  left: 'Turn left',
  right: 'Turn right',
  label: 'Your room in 3D. Drag to turn it, or use the buttons.',
  stand: 'Stand inside',
} as const;

export const WALK = {
  label: 'Walking through your planned room',
  opening: 'Opening your room',
  back: 'Back to your plan',
  failed: 'Walking through the room does not work on this phone. You can still turn it here.',
  unreachable: 'The walk did not open. Check your connection and try again.',
} as const;

export const KEPT_ROOMS = {
  title: 'Rooms you designed',
  row: (version: number, money: string) => `Version ${version}, ${money} at example rates`,
} as const;
