import type { PlanSource, PlanStatusStep } from '@tatva/contracts';

/**
 * BF-151 / DS-041 (D-BF-1510 to D-BF-1519, REVIEW): every word of the phone app's home plan
 * viewer and its "Ask about this plan" sheet. Mirrored in `design-sheets/copy.md`. No em dashes;
 * the word "AI" appears only inside the exact honesty labels (`HONESTY_LABELS`).
 */
export const PLAN_APP = {
  accountRow: 'Home plans (preview)',
  /** PS-02: a room on a plan traced over an image that was never scaled. */
  notScaled: 'Not scaled yet',
  listTitle: 'Your home plans',
  viewOnly: 'View only on the phone',
  /** 065: on the 3D tab, for someone who may edit: where sizes are changed. */
  viewOnly3d: '3D is view only. To change sizes, use Edit plan.',
  otherPlans: 'Plans not in a project',
  /** Followed by the web address when the app knows it (EXPO_PUBLIC_SITE_URL). */
  empty: 'Your home plans appear here. Make one on a laptop or tablet at',
  emptyNoSite: 'Your home plans appear here. Make one on a laptop or tablet.',
  emptyCreate: 'Your home plans appear here once you make one.',
  loading: 'Opening your plan',
  listLoading: 'Loading your home plans',
  error: 'Your plan could not be opened. Try again.',
  listError: 'Your home plans could not be loaded. Try again.',
  listOffline: "You're offline. Connect to see your home plans.",
  tryAgain: 'Try again',
  offline: "You're offline",
  /** 063: said with the version and its time under the drawing. */
  offlineBody: 'Actions are paused until you are back. You can still look at this plan.',
  offlineNoCache: "You're offline. Connect to open this plan.",
  notAvailable: 'This plan is not available',
  notAvailableBody: 'It may have been deleted, or it is not shared with you.',
  newer: 'This plan was made with a newer version of Tatva. Update the app to view it.',
  tabs: {
    plan: 'Plan',
    rooms: 'Rooms',
    iso: '3D',
    checks: 'Checks',
    estimate: 'Estimate',
    spatial: 'Spatial',
  },
  fit: 'Fit',
  roomList: 'Room list',
  turnLeft: 'Turn left',
  turnRight: 'Turn right',
  tooLarge: "This home is too large for the phone's 3D view. The 2D plan shows everything.",
  isoEmpty: 'Nothing to show in 3D yet: the plan has no walls.',
  noRooms: 'This plan has no rooms yet.',
  /** PS-05: one blocker of "Fix these first", marked on the drawing. */
  markedPlan: 'Fix this part of the plan',
  showHint: 'Shows it on the plan',
  markedBody: 'Marked on the plan below.',
  roomUnscaled: 'not scaled yet. Set the scale from one length you know, then ask again.',
  roomOpen: 'Size not known yet: the room is not closed by walls',
  notKnown: 'Not known yet',
  openRoom: 'Open in room designer',
  designRoom: 'Design this room',
  designingRoom: 'Opening the room designer',
  designRoomFailed: 'This room could not be opened in the room designer. Try again.',
  notLinked: "No room design yet. The plan's owner can start one.",
  checksEmpty: 'Nothing was checked: the plan has no walls or rooms yet.',
  checksNone: 'The checks flag nothing on this plan.',
  /** 062, 063: when the version on screen was saved, also the one kept for no connection. */
  /** PS-04 (AC-9): the drawing files made from the plan. */
  files: {
    title: 'Drawing files',
    kept: 'Files are kept for a short time after they are made.',
    matches: 'Matches this plan.',
    earlier: (n: number) => `Made from an earlier version ${n}.`,
    made: (at: string) => `Made ${at}`,
    open: 'Open',
    openNamed: (name: string) => `Open ${name}`,
    offline: 'Needs a connection',
    listOffline: 'The list of files needs a connection.',
    failed: 'This file could not be opened. It may no longer be kept.',
  },
  versionSaved: (n: number, at: string) => `Plan version ${n}, saved ${at}. Pinch to zoom.`,
  /** 062: the drawing's outside size, for a screen reader; the drawing shows it as lines. */
  overall: (width: string, depth: string) => `${width} wide and ${depth} deep outside.`,
  /** PS-04: the area line under the drawing; every room of the floor, inside its walls. */
  roomsTotal: (area: string, estimated: boolean) =>
    `The rooms add up to ${estimated ? 'about ' : ''}${area}, inside the walls.`,
  /** PS-02: what the sizes on the drawing are measured between. */
  sizeBasis: 'Room sizes are wall centre to wall centre. Overall sizes are outside.',
  /** The letter beside the north arrow. */
  north: 'N',
  editRoom: (room: string) => `Edit ${room}`,
  ask: 'Ask about this plan',
  askTitle: 'Ask about this plan',
  askLead: 'Ask what a room is, how big it is, why something is marked, or about Vastu.',
  composer: 'Type a question',
  send: 'Send',
  close: 'Close',
  you: 'You',
  tatva: 'Tatva',
  notUnderstood: 'I could not understand that. Try one of these:',
  changeOnLaptop:
    'I can answer questions here, not change the plan. Its owner can change it with Edit plan.',
  whichRoom: 'More than one room fits. Name the room as the plan does, for example {example}.',
  noRoom: 'I could not find that room in this plan. Name a room from the plan.',
  level: 'Floor',
  /** EC-019 (EC-J-06): a home project's people and checklist. */
  people: 'People and checklist',
} as const;

/** Room provenance in the screen words of `06` section 6 (D-BF-1510's companion, D-BF-1514). */
export const PROVENANCE_WORDS: Readonly<Record<PlanSource, string>> = {
  user: 'You said',
  ai_estimate: "Tatva's guess, please check",
  extracted: 'Read from your drawing',
  calibrated: 'Read from your drawing',
  sensor: 'Measured on site',
  site_verified: 'Measured on site',
};

/** Weakest first: a room shows the weakest source of its walls (DS-041 item 7). */
export const PROVENANCE_ORDER: readonly PlanSource[] = [
  'ai_estimate',
  'extracted',
  'calibrated',
  'user',
  'sensor',
  'site_verified',
];

/**
 * The status ladder in homeowner words (D-BF-1513). The web's Advanced labels say "AI generated"
 * for the first step; the phone never shows "AI" outside an honesty label, and the layout rules
 * are not AI, so the first step reads "Made by Tatva".
 */
export const STEP_WORDS: Readonly<Record<PlanStatusStep, string>> = {
  ai_generated: 'Made by Tatva',
  user_edited: 'Changed by you',
  rule_checked: "Checked by Tatva's rules",
  geometry_validated: 'Shape checked',
  professionally_reviewed: 'Reviewed by a professional',
  site_verified: 'Checked on site',
  execution_approved: 'Approved for building',
};

/**
 * A copy of the web's honesty labels (`apps/web/src/components/plan-studio/honesty.ts`); the app
 * cannot import from the web app, so `plan-conversation.test.tsx` checks this copy against that
 * file word for word (BF-151 section 12).
 */
export const HONESTY_LABELS = Object.freeze({
  ruleReader: "Understood by Tatva's rule-based reader (not Tatva AI)",
  model: 'Suggested by Tatva AI. Check before applying',
  ruleTable: "From Tatva's rule table",
  modelExplained: "Explained by Tatva AI from Tatva's rule table",
  layout: "Made by Tatva's layout rules (not Tatva AI)",
} as const);

/** The plan assistant in "Ask about this plan", for an owner or editor. */
export const PLAN_ASSIST = {
  lead: 'Ask about a room, a check or Vastu, or ask Tatva AI for a change: "Make the kitchen 1 ft wider". You see it before anything is saved.',
  reading: 'Tatva AI is reading your request',
  make: 'Make this change',
  making: 'Saving',
  notNow: 'Not now',
  undo: 'Undo this change',
  made: (v: number) => `Done. Saved as version ${v}.`,
  undone: (v: number) => `Taken back. Saved as version ${v}.`,
  dropped: 'Left as it was.',
  cannot: (why: string) => `That cannot be done. ${why}`,
  offline: "You're offline. Connect and ask again.",
  failed: 'That could not be read just now. Try again.',
  moved: 'The plan has changed since. Ask again.',
  notSaved: 'The change could not be saved. Try again.',
  consent: 'Turn on Tatva AI',
  newChecks: (n: number) => (n === 1 ? 'Adds 1 check to look at:' : `Adds ${n} checks to look at:`),
  clearedChecks: (n: number) => (n === 1 ? 'Clears 1 check.' : `Clears ${n} checks.`),
} as const;

export type PhoneHonestyLabel = (typeof HONESTY_LABELS)['ruleReader' | 'ruleTable'];

export const fill = (s: string, vars: Record<string, string>): string =>
  s.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);

/** "Plan a new house" on the phone (15 Dec 2026). The engine makes the layouts, so only the reading
 * of the person's words is named as Tatva AI. */
export const NEW_PLAN = {
  entry: 'Plan a new house',
  title: 'Plan my home',
  defaultName: 'My home',
  wordsTitle: 'Describe the home you want',
  wordsLede:
    'Tatva AI reads your words and fills in the details. You check them before anything is made.',
  wordsLabel: 'Your home, in your own words',
  wordsExample:
    'For example: a 30 by 50 ft plot facing east, three bedrooms, a closed kitchen, a pooja room and parking for one car.',
  readWords: 'Continue',
  reading: 'Reading your words',
  readFailed: 'Your words could not be read. Try again, or fill in the details yourself.',
  fillIn: 'Fill in the details myself',
  detailsTitle: 'Check the details',
  detailsLede: 'Only the plot size is needed. Everything else can stay as it is.',
  readByTatvaAi: 'Filled in by Tatva AI from your words. Please check each one.',
  readByRules:
    'Filled in from your words by simple rules, without Tatva AI. Please check each one.',
  name: 'Project name',
  into: 'Save it in',
  intoNew: 'A new project',
  width: 'Plot width, ft',
  depth: 'Plot depth, ft',
  sideError: 'Enter 10 to 196',
  home: 'Kind of home',
  homes: {
    independent_house: 'Independent house',
    row_house: 'Row house',
    villa: 'Villa',
    apartment: 'Apartment',
  },
  facing: 'Which way the plot faces',
  facings: { north: 'North', east: 'East', south: 'South', west: 'West' },
  facingUnknown: 'Not sure',
  floors: 'Floors',
  floorWords: { 1: 'One floor', 2: 'Two floors, one home' },
  bedrooms: 'Bedrooms',
  bathrooms: 'Bathrooms',
  cars: 'Car parking',
  kitchen: 'Kitchen',
  kitchens: { closed: 'Closed', open: 'Open' },
  extras: 'Also include',
  extraWords: {
    pooja: 'Pooja room',
    study: 'Study',
    utility: 'Utility',
    store: 'Store',
    balcony: 'Balcony',
    foyer: 'Foyer',
  },
  vastu: 'Follow Vastu',
  vastuNeedsFacing: 'Choose which way the plot faces, so Vastu can be followed.',
  make: 'Show layouts',
  making: 'Making layouts',
  makeFailed: 'The layouts could not be made. Try again.',
  layoutsTitle: (n: number) =>
    n === 1 ? 'One layout for your plot' : `${n} layouts for your plot`,
  layoutsLede:
    'These are early designs, not drawings to build from. You can change the one you pick.',
  noneTitle: 'No layout fits yet',
  noneBody: 'Try a larger plot or fewer rooms.',
  change: 'Change the details',
  use: 'Use this layout',
  saving: 'Saving your home',
  saveFailed: 'Your home could not be saved. Try again.',
  limit: 'You have reached the number of plans you can keep. Delete one, then try again.',
  toImprove: (text: string) => `To improve: ${text}`,
  pictureOf: (title: string, floor: string) => `${title}, ${floor}`,
} as const;

/** The Spatial tab: the web panel's own words (`SpatialFindingsPanel`). */
export const SPATIAL_APP = {
  explain: 'Explain in plain words',
  explainA11y: (statement: string) => `Explain in plain words: ${statement}`,
  explaining: 'Explaining',
  explainFailed: 'Could not explain this just now. The reason above still holds.',
  byModel: "Worded by Tatva AI from Tatva's own explanation; the numbers are Tatva's.",
  byTatva: "Tatva's own explanation.",
  consent: 'Agree to Tatva AI help in your account to have this reworded.',
  fixes: 'Easy fixes first. Use Edit plan to make a change; nothing changes on its own.',
};
