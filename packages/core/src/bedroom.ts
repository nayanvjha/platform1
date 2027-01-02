/**
 * The words and small rules of the bedroom page, once, for the website and the
 * phone app. Nothing here designs, checks or prices a room: that happens on Tatva's server.
 */

/** What a person can say about a new bedroom before anything is drawn. */
export const NEEDS = [
  { id: 'queen', label: 'Queen bed', words: 'a queen bed' },
  { id: 'king', label: 'King bed', words: 'a king bed' },
  { id: 'wardrobe', label: 'Wardrobe', words: 'a wardrobe with drawers and hinged doors' },
  { id: 'table', label: 'Study table', words: 'a study table' },
  { id: 'books', label: 'Space for books', words: 'bookshelves' },
] as const;
export type Need = (typeof NEEDS)[number]['id'];
export const BUDGETS = [200_000, 300_000, 500_000] as const;

export interface Size {
  ft: string;
  in: string;
  /** To the millimetre, when it came from a plan and nobody has typed over it. */
  mm?: number;
}
export interface Start {
  needs: Need[];
  /** Whole rupees, or null when the person is not sure yet. */
  budget: number | null;
  width: Size;
  length: Size;
}
export const FIRST: Start = {
  needs: ['queen', 'wardrobe'],
  budget: 300_000,
  width: { ft: '', in: '' },
  length: { ft: '', in: '' },
};

/** Only one bed can be asked for, so choosing one takes the other away. */
export function toggle(needs: readonly Need[], id: Need): Need[] {
  if (needs.includes(id)) return needs.filter((n) => n !== id);
  const other = id === 'queen' ? 'king' : id === 'king' ? 'queen' : null;
  return [...needs.filter((n) => n !== other), id];
}

/** What is wrong with a typed length, and which of its two boxes has to change. */
export interface Wrong {
  error: string;
  at: 'ft' | 'in';
}
/** Inches are read to a tenth, and twelve of them are a foot. */
export const inchesWrong = (typed: string): Wrong | null => {
  const inch = typed.trim() || '0';
  return /^\d{1,2}(\.\d)?$/.test(inch) && Number(inch) < 12
    ? null
    : { error: 'Use inches below 12, for example 6', at: 'in' };
};

/** Millimetres from feet and inches, or what is wrong with them. */
export function side(v: Size): { mm: number } | Wrong {
  const ft = v.ft.trim();
  const inch = v.in.trim() || '0';
  const wrong = inchesWrong(inch);
  if (wrong) return wrong;
  if (!ft) return { error: 'Add the feet, for example 12', at: 'ft' };
  if (!/^\d{1,2}$/.test(ft)) return { error: 'Use whole feet, for example 12', at: 'ft' };
  const mm = v.mm ?? Math.round(Number(ft) * 304.8 + Number(inch) * 25.4);
  if (mm < 2_100 || mm > 7_500)
    return { error: 'This works for walls from 7 to 24 feet', at: 'ft' };
  return { mm };
}

/** The same sentence a person would write, so that one reader serves the form and the chat. */
export function startWords(s: Start): string {
  const [w, l] = [side(s.width), side(s.length)];
  if ('error' in w || 'error' in l) throw new Error('The sizes are not ready');
  const needs = NEEDS.filter((n) => s.needs.includes(n.id)).map((n) => n.words);
  const list =
    needs.length > 1 ? `${needs.slice(0, -1).join(', ')} and ${needs.at(-1)!}` : needs[0];
  return [
    `My bedroom is ${w.mm} mm by ${l.mm} mm.`,
    list ? `I need ${list}.` : '',
    s.budget ? `Budget Rs ${s.budget.toLocaleString('en-IN')}.` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

export type WallSide = 'top' | 'right' | 'bottom' | 'left';
/**
 * Where a person says the door and the windows are. It goes to Tatva's server as
 * their own words, so it is kept as something they said: never as assumed, and never as measured.
 */
export interface Placed {
  kind: 'door' | 'window';
  side: WallSide;
  /** From the left corner of a top or bottom wall, or the top corner of a left or right wall. */
  at_mm: number;
  width_mm: number;
  height_mm: number;
  sill_mm: number;
}
export interface RoomSize {
  width_mm: number;
  length_mm: number;
}

/** What is drawn until a person has other sizes. The server uses the same ones. */
export const USUAL = {
  door: { width_mm: 900, height_mm: 2_100, sill_mm: 0 },
  window: { width_mm: 1_500, height_mm: 1_200, sill_mm: 900 },
} as const;
const CORNER_MM = 150;
export const isFlat = (side: WallSide) => side === 'top' || side === 'bottom';
export const wallOf = (r: RoomSize, side: WallSide) => (isFlat(side) ? r.width_mm : r.length_mm);
/** The corner a distance is taken from. */
export const cornerOf = (side: WallSide) => (isFlat(side) ? 'left' : 'top');

/** The same opening, moved only as far as it must be to stand on its wall. */
export const kept = (r: RoomSize, o: Placed): Placed => ({
  ...o,
  at_mm: Math.max(0, Math.min(wallOf(r, o.side) - o.width_mm, o.at_mm)),
});
/** On this wall, where such an opening usually is. */
export function usually(r: RoomSize, side: WallSide, o: Omit<Placed, 'side' | 'at_mm'>): Placed {
  const free = wallOf(r, side) - o.width_mm;
  return kept(r, {
    ...o,
    side,
    at_mm: o.kind === 'door' ? free - CORNER_MM : Math.round(free / 2),
  });
}
/** Two openings in one place, or null. */
export function clash(all: readonly Placed[]): string | null {
  for (const [i, a] of all.entries())
    for (const b of all.slice(i + 1))
      if (a.side === b.side && a.at_mm < b.at_mm + b.width_mm && b.at_mm < a.at_mm + a.width_mm)
        return a.kind === b.kind
          ? `Two ${a.kind}s are in the same place on the ${a.side} wall. Move one of them.`
          : `The door and a window are in the same place on the ${a.side} wall. Move one of them.`;
  return null;
}

/** As a person would write it. A size is named only when it is not the usual one. */
export function openingWords(all: readonly Placed[]): string {
  return all
    .map((o) => {
      const u = USUAL[o.kind];
      const parts = [
        o.width_mm === u.width_mm ? '' : `${o.width_mm} mm wide`,
        o.height_mm === u.height_mm ? '' : `${o.height_mm} mm high`,
        o.sill_mm === u.sill_mm ? '' : `${o.sill_mm} mm above the floor`,
        `${o.at_mm} mm from the ${cornerOf(o.side)} corner`,
      ].filter(Boolean);
      return `The ${o.kind} on the ${o.side} wall is ${parts.join(', ')}.`;
    })
    .join(' ');
}

/** What of the door and window the person never placed, in words, or null when they placed both. */
export function assumedLine(facts: readonly { field: string; value?: unknown }[]): string | null {
  const value = facts.findLast((f) => f.field === 'openings')?.value;
  const placed = new Set(
    (Array.isArray(value) ? value : []).map((o: { kind?: unknown }) => o.kind),
  );
  const rest = ['door', 'window'].filter((k) => !placed.has(k));
  if (!rest.length) return null;
  return `Tatva assumed where the ${rest.join(' and ')} ${rest.length > 1 ? 'are' : 'is'}.`;
}

/** Changes to try when the last answer brought none of its own. */
export const tries = (scene: {
  cabinet_runs?: readonly { family?: unknown; shutter?: unknown }[] | undefined;
}) => {
  const wardrobe = scene.cabinet_runs?.find((r) => r.family === 'wardrobe');
  if (!wardrobe) return [{ label: 'Add a wardrobe', say: 'Add a wardrobe' }];
  const doors =
    wardrobe.shutter === 'sliding' ? 'Change to hinged doors' : 'Change to sliding doors';
  return [
    { label: 'Make the wardrobe 1 ft wider', say: 'Make the wardrobe 300 mm wider' },
    { label: doors, say: doors },
    { label: 'Make the wardrobe 1 ft narrower', say: 'Make the wardrobe 300 mm narrower' },
  ];
};

/** "7 ft 10 in", to the nearest inch: how a homeowner gives a size and reads it back. */
export function feet(mm: number): string {
  const inches = Math.round(mm / 25.4);
  const [ft, rest] = [Math.floor(inches / 12), inches % 12];
  return [ft ? `${ft} ft` : '', rest || !ft ? `${rest} in` : ''].filter(Boolean).join(' ');
}
/**
 * A sentence from the engine for a homeowner: feet first, with the exact millimetres after them. Small
 * sizes and pairs such as "600 to 750 mm" stay as they were written.
 */
export const inFeet = (text: string) =>
  said(text).replace(
    /(\d[\d,]* (?:to|by|or|and) )?(\d[\d,]*) mm\b/g,
    (all: string, pair: string | undefined, n: string) => {
      const mm = Number(n.replace(/,/g, ''));
      return pair || mm < 100 ? all : `${feet(mm)} (${all})`;
    },
  );

/**
 * Whole rupees as Tatva writes money everywhere (`RUPEES_PREFIX` in @tatva/contracts): "Rs 1,76,035"
 * with a no-break space, never the rupee sign.
 */
const RS = 'Rs\u00a0';
export const lakh = (rupees: number) => `Around ${RS}${rupees / 100_000} lakh`;
/** A sentence from the engine, which writes the rupee sign, in the same way of writing money. */
export const said = (text: string) => text.replace(/₹\s?/g, RS);
export const money = (paise: number) => `${RS}${Math.round(paise / 100).toLocaleString('en-IN')}`;
export const signed = (paise: number) =>
  paise === 0 ? 'Same price' : `${paise > 0 ? '+' : '−'}${money(Math.abs(paise))}`;

/** What a price leaves of the budget, in whole rupees. `limit` is null without a budget. */
export const budgetLine = (total: number, limit: number | null) =>
  limit === null
    ? 'Example rates, not a quotation.'
    : total <= limit
      ? `${money(limit - total)} left of ${money(limit)}. Example rates, not a quotation.`
      : `${money(total - limit)} over ${money(limit)}. Example rates, not a quotation.`;

interface Priced<S> {
  scene: S;
  estimate: { total_paise: number };
  difference_paise: number;
}
/** The proposal as asked, or one of the other ways to do it. */
export function wayOf<S>(
  p: Priced<S> & { alternatives: readonly (Priced<S> & { id: string })[] },
  id: string | null,
) {
  const a = p.alternatives.find((x) => x.id === id) ?? p;
  return { scene: a.scene, total: a.estimate.total_paise, difference: a.difference_paise };
}

/** "What stays": the parts of the room that the change does not touch, as one line. */
export function stays(p: {
  scene: {
    cabinet_runs?: readonly { id: string }[];
    furniture: readonly { id: string; item: { label: string } }[];
  };
  statement: { changes: readonly { item_id?: string | null; run_id?: string | null }[] };
}): string {
  const touched = new Set(p.statement.changes.map((c) => c.item_id));
  const run = new Set(p.statement.changes.map((c) => c.run_id));
  const parts = [
    ...(p.scene.cabinet_runs ?? []).filter((r) => !run.has(r.id)).map(() => 'wardrobe'),
    ...p.scene.furniture.filter((f) => !touched.has(f.id)).map((f) => f.item.label.toLowerCase()),
    'walls',
    'door and window',
  ];
  const line = parts.join(', ');
  return line.charAt(0).toUpperCase() + line.slice(1);
}

interface Making {
  scene: {
    rooms: Coloured['rooms'];
    cabinet_runs?:
      | readonly { shutter?: unknown; shutter_finish?: unknown; modules: readonly object[] }[]
      | undefined;
  };
  making: readonly { kind?: unknown; text: string }[];
}
/**
 * What the making of a changed wardrobe leaves to say. A thing that cannot be made as drawn is said
 * in full. What only the maker can settle is one plain line, with the maker's own words apart from it;
 * a change of colours alone changes none of it, so it is not said again.
 */
export function makingOf(p: Making, now: Coloured): { say: string[]; maker: string[] } {
  if (onlyColours(now, p.scene)) return { say: [], maker: [] };
  const maker = p.making.filter((m) => m.kind !== 'problem').map((m) => m.text);
  const sliding = p.scene.cabinet_runs?.some((r) => r.shutter === 'sliding');
  const drawers = p.scene.cabinet_runs?.some((r) =>
    r.modules.some((m) => 'inside' in m && m.inside === 'drawers'),
  );
  const line = sliding
    ? `Your maker chooses the sliding track and confirms the door sizes and the depth${drawers ? ', and that the drawers open clear of the doors' : ''}.`
    : 'Your maker confirms the doors and their hinges before making them.';
  return {
    say: [
      ...p.making.filter((m) => m.kind === 'problem').map((m) => m.text),
      ...(maker.length ? [line] : []),
    ],
    maker,
  };
}

interface Asked {
  answers: readonly { label: string; say: string }[];
}
/** Questions and conflicts both come with answers the person can press. */
export const answersOf = (
  r: { questions: readonly Asked[]; conflicts: readonly Asked[] } | null,
): { label: string; say: string }[] =>
  r
    ? [...r.questions, ...r.conflicts].flatMap((q) =>
        q.answers.map((a) => ({ label: a.label, say: a.say })),
      )
    : [];

interface Coloured {
  rooms: readonly { finishes?: object | null | undefined }[];
  cabinet_runs?: readonly { shutter_finish?: unknown }[] | undefined;
}
/** Whether two plans differ in nothing but their colours, as a chosen look leaves them. */
export const onlyColours = (a: Coloured, b: Coloured): boolean => {
  const shape = (s: Coloured) =>
    JSON.stringify({
      ...s,
      rooms: s.rooms.map((r) => ({ ...r, finishes: null })),
      cabinet_runs: (s.cabinet_runs ?? []).map((r) => ({ ...r, shutter_finish: null })),
    });
  return shape(a) === shape(b);
};
/** Beside the other plans: choosing one leaves out the changes made since. */
export const OTHER_PLANS =
  'These are as Tatva first drew them, without your changes. Your versions stay here to open again.';
/** What a look leaves alone, for the change sheet. */
export const LOOK_STAYS =
  'Every wall, door, window and piece of furniture stays in its place, at the same size.';
/** Whether a room already has a look. */
export const hasLook = (
  v: {
    scene: {
      rooms: readonly { finishes?: { wall?: unknown; floor?: unknown } | null | undefined }[];
    };
    options: { finish: string };
  },
  look: { made: string; wall: string; floor: string },
): boolean => {
  const f = v.scene.rooms[0]?.finishes;
  return v.options.finish === look.made && f?.wall === look.wall && f.floor === look.floor;
};

/** Words for the three designs of a room's look, and what is asked for them. */
export const DESIGNS = {
  title: 'Three designs for this room',
  lede: 'Colours, cloth and light for your own plan. Your walls, furniture and price stay as they are.',
  working: 'Working out three designs for this room',
  ask: 'What do you like, or never want?',
  example: 'Deep green, natural wood, no blue',
  show: 'Show designs',
  others: 'Show three others',
  none: 'This room cannot be designed yet. Its plan and 3D view are ready to use.',
  away: 'Tatva could not work out the designs just now.',
  busy: 'That was a lot of asks at once. Wait a minute, then try again.',
  offline: 'You seem to be offline.',
  again: 'Try again',
  why: 'Why this design',
  made: 'What it is made of',
  light: 'Light',
  lightNote: 'These are first estimates for a lighting designer to check.',
  weak: 'Where it falls short',
  open: 'What Tatva did not know',
  alt: (title: string) => `Drawing of your room as “${title}”`,
  choose: 'What should Tatva design?',
  plain: 'Colours and cloth',
  furnish: 'Furniture and ceiling too',
  furnishLede:
    'New furniture, lamps, a wall and a ceiling, drawn in your own plan. Your plan and price stay as they are.',
  furnishWorking: 'Designing furniture for this room. This can take 20 seconds.',
  pieces: 'Furniture and lamps',
  surfaces: 'Walls, ceiling and fan',
  size: (s: { width: number; depth: number; height: number }) =>
    `${[s.width, s.depth, s.height].map((n) => Math.round(n).toLocaleString('en-IN')).join(' × ')} mm (wide, deep, high)`,
  lumens: (n: number) => `about ${n.toLocaleString('en-IN')} lumens`,
} as const;
/** A realistic picture of one of those designs (`lab_room_picture`). */
export const PICTURES = {
  title: 'Your realistic pictures',
  make: 'See it as a real picture',
  signIn: 'Sign in to see it as a real picture',
  asking: 'Asking',
  sent: 'a drawing of this room in the design you chose, without your name.',
  making: (title: string) =>
    `Tatva AI is making the picture of “${title}”. It takes about a minute, and you can go on with your room.`,
  failed: (title: string) =>
    `The picture of “${title}” could not be made, and it was not counted. You can ask again.`,
  alt: (title: string) => `Tatva AI picture of your room as “${title}”`,
  about: 'A picture is for the look only. Your plan keeps the sizes and the price.',
  left: (n: number) => `You can have ${n} more ${n === 1 ? 'picture' : 'pictures'} for now.`,
  none: 'You have had all your pictures for now.',
  full: 'Tatva AI has made all the pictures it can for today. Please come back tomorrow.',
  offline: 'You seem to be offline.',
  waiting: 'Tatva AI is still making another picture for you. Wait for that one first.',
  away: 'Tatva AI could not do this just now.',
} as const;
/** Ideas that Tatva AI writes from the person's own words (`lab_room_ideas`). */
export const IDEAS = {
  title: 'Ideas for this room',
  choose: 'Ideas by Tatva AI',
  lede: 'Three ideas written from your own words, each led by one thing you will remember. Your plan and price stay as they are.',
  start: 'Say what you like in your own words, then ask for ideas.',
  write: 'Write three ideas',
  working: 'Tatva AI is writing three ideas for this room. This can take 40 seconds.',
  sent: 'your words about this room and the names of its furniture, without your name.',
  leads: 'What leads the room',
  why: 'Why it suits you',
  colours: 'Colours',
  things: 'What else belongs to it',
  care: 'Living with it',
  limit: 'Tatva AI has reached its limit for now. The other designs are still here.',
  closed: 'Ideas by Tatva AI are open to a few people first. The other designs are here for you.',
  away: 'Tatva AI could not write ideas just now.',
} as const;
export const LIKES = ['Light and calm', 'Warm and natural', 'Deep and quiet', 'Colourful'] as const;
/** A few words from the service as a sentence of their own. */
export const sentence = (text: string) =>
  `${text.slice(0, 1).toUpperCase()}${text.slice(1)}${/[.!?]$/.test(text) ? '' : '.'}`;
/** The last round there is; `round` starts at nought. */
export const LAST_ROUND = 20;

/** What to ask for, in the person's own words. Without any, the designs suit the room alone. */
export function designsAsk<S>(
  facts: readonly { field: string; value?: unknown }[],
  v: { scene: S; estimate: { total_paise: number }; options: { finish: string } },
  typed: string,
  round: number,
  furnish = false,
) {
  const budget = facts.findLast((f) => f.field === 'budget')?.value;
  return {
    scene: v.scene,
    finish: v.options.finish,
    words: typed.trim().slice(0, 500),
    budget_paise: typeof budget === 'number' && budget > 0 ? Math.round(budget * 100) : null,
    price_paise: v.estimate.total_paise > 0 ? v.estimate.total_paise : null,
    round,
    ...(furnish && { furnish }),
  };
}

/** What to ask Tatva AI for ideas: the same room and words, and nothing of a round. */
export function ideasAsk<S>(
  facts: Parameters<typeof designsAsk<S>>[0],
  v: Parameters<typeof designsAsk<S>>[1],
  typed: string,
) {
  const { scene, finish, words, budget_paise, price_paise } = designsAsk(facts, v, typed, 0);
  return { scene, finish, words, budget_paise, price_paise };
}

/** One of those ideas, to be made into a picture. `id` came with them. */
export function picturedIdea<S>(
  ask: ReturnType<typeof ideasAsk<S>>,
  id: string,
  idea: { pick: number; title: string },
) {
  const { words, budget_paise, price_paise } = ask;
  return { words, budget_paise, price_paise, round: 0, pick: idea.pick, title: idea.title, ideas: id }; // prettier-ignore
}

/** The design in the `pick`th place of what an ask gave, to be made into a picture. */
export function picturedDesign(ask: ReturnType<typeof designsAsk>, pick: number, title: string) {
  const { words, budget_paise, price_paise, round, furnish } = ask;
  return { words, budget_paise, price_paise, round, ...(furnish && { furnish }), pick, title };
}
