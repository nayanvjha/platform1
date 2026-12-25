import { ProjectContext, type ProjectRole } from '@tatva/contracts';
import { emptyRequirements, oneRoomScene } from '@tatva/design';
import { describe, expect, it } from 'vitest';
import {
  buildContext,
  carriesContact,
  readRequestBrief,
  type ContextInput,
} from './project-context.service';

/** INT-01: what each audience may read. The limits are pure code, so no database is needed. */
const PID = '11111111-1111-4111-8111-111111111111';
const PLAN = '22222222-2222-4222-8222-222222222222';
const BOARD = '33333333-3333-4333-8333-333333333333';
const LOCALITY = '44444444-4444-4444-8444-444444444444';
const AT = '2026-12-22T10:05:00.000Z';
const none = { count: 0, ids: [] };

const base = (over: Partial<ContextInput> = {}): ContextInput => ({
  brain: {
    project: { id: PID, name: 'Rao residence' },
    brief: null,
    requirements: null,
    confirmations: [],
    rows: [],
    plan: null,
    approvals: null,
    jobs: null,
    remembered: null,
    generatedAt: AT,
  },
  role: 'owner',
  requestBrief: null,
  styles: null,
  linked: { boards: none, concepts: none, plans: none, products: none },
  ...over,
});

function planOf(name: string) {
  const scene = oneRoomScene('Rao residence', {
    type: 'living',
    length_mm: 4_000,
    width_mm: 3_000,
  });
  scene.rooms[0] = { ...scene.rooms[0]!, name };
  scene.rooms.push({
    id: 'r2',
    level_id: scene.levels[0]!.id,
    name: "Aryan's room",
    type: 'bedroom',
    anchor: { x_mm: 90_000, y_mm: 90_000 },
    finishes: null,
  });
  return { id: PLAN, title: 'Rao residence', version: 1, scene };
}

const full = (words: string, role: ProjectRole = 'owner'): ContextInput => {
  const b = base();
  return {
    ...b,
    role,
    brain: {
      ...b.brain,
      requirements: { ...emptyRequirements(), city: 'Indore' },
      plan: planOf(words.slice(0, 40)),
      remembered: [
        { id: 'm1', text: words, at: AT },
        { id: 'm2', text: 'Keep the oak floor', at: AT },
      ],
    },
    requestBrief: {
      room_focus: 'kitchen',
      area_sqft: 120,
      budget_band: '5_to_15l',
      timeline: '1_to_3_months',
      locality_id: LOCALITY,
      pincode: '452001',
    },
    styles: ['japandi'],
    linked: { ...b.linked, boards: { count: 1, ids: [BOARD] } },
  };
};

describe('buildContext', () => {
  it('a project with nothing yet is a valid context', () => {
    const c = ProjectContext.parse(buildContext(base(), 'self'));
    expect(c.project).toEqual({ id: PID, name: 'Rao residence', kind: 'project' });
    expect(c.place).toBeUndefined();
    expect(c.request_brief).toBeUndefined();
    expect(c.rooms).toBeUndefined();
  });

  it('self reads the answers unchanged, the room sizes and the links', () => {
    const input = full('Warm wood everywhere');
    const c = ProjectContext.parse(buildContext(input, 'self'));
    expect(c.request_brief).toEqual(input.requestBrief);
    expect(c.place).toEqual({ city: 'Indore', pincode_area: '452' });
    const [living, bedroom] = c.rooms!;
    expect(living).toMatchObject({ name: 'Warm wood everywhere', type: 'living' });
    // 4 m by 3 m between wall centres is 129 sq ft; inside the walls it is a little less.
    expect(living!.area_sqft).toBeGreaterThan(90);
    expect(living!.area_sqft).toBeLessThanOrEqual(129);
    // No closed outline: no size is said, none is guessed.
    expect(bedroom).toMatchObject({ name: "Aryan's room", type: 'bedroom' });
    expect(bedroom!.area_sqft).toBeUndefined();
    expect(bedroom!.size_label).toBeUndefined();
    expect(c.linked!.boards).toEqual({ count: 1, ids: [BOARD] });
    expect(c.style_hints).toEqual(['japandi']);
  });

  it.each(['viewer', 'commenter', 'professional'] as const)(
    'a %s does not read the kept answers',
    (role) => {
      const c = buildContext(full('Warm wood', role), 'self');
      expect(c.request_brief).toBeUndefined();
      expect(c.place).toEqual({ city: 'Indore' });
      expect(c.sources).not.toContain('request_brief');
    },
  );

  it('tatva_ai reads the facts without names, ids, the pincode or the locality', () => {
    const c = ProjectContext.parse(buildContext(full('Warm wood everywhere'), 'tatva_ai'));
    expect(c.project).toEqual({ kind: 'project' });
    expect(c.request_brief).toEqual({
      room_focus: 'kitchen',
      area_sqft: 120,
      budget_band: '5_to_15l',
      timeline: '1_to_3_months',
    });
    expect(c.rooms!.map((r) => r.name)).toEqual(['living room', 'bedroom']);
    expect(c.linked!.boards).toEqual({ count: 1, ids: [] });
    expect(c.decisions!.map((d) => d.text)).toContain('Keep the oak floor');
    const all = JSON.stringify(c);
    for (const secret of ['Rao', 'Aryan', PID, PLAN, BOARD, LOCALITY, '452001'])
      expect(all).not.toContain(secret);
  });

  it('caps every text at 200 characters for tatva_ai', () => {
    const c = buildContext(full('wood '.repeat(58)), 'tatva_ai');
    const lengths = c.decisions!.map((d) => d.text.length);
    expect(Math.max(...lengths)).toBe(200);
  });

  // AC-2: 20 projects whose words carry a way to reach or find someone.
  const REACH = [
    'Call 98765 43210 after six',
    'Call 9876543210',
    'Ring +91 98765 43210',
    'Ring +91-9876543210',
    'Phone 98765-43210',
    'Mail asha.rao@example.com',
    'Mail ASHA@EXAMPLE.CO.IN today',
    'Deliver to 452001',
    'Deliver to 452 001',
    'Flat no 12, second floor',
    'House No. 4, blue gate',
    'Plot number 88',
    'Door #7 on the left',
    'H.No 23 behind the temple',
    'Near MG Road',
    'On Station Street',
    'Shanti Nagar side',
    'Green Park Colony',
    'Sector 56 house',
    'Lotus Apartments, wing B',
    '12 MG Road, Indore',
    'Her home is 45 Station Street',
    'Flat 12, Green Heights',
    'B-204 Green Heights, Whitefield',
    'A-14 Vasant Vihar, New Delhi',
    '#45, 3rd Cross, Indiranagar, Bengaluru',
    '2nd floor, 14/3 Residency Road, Bengaluru',
    'Lives at 21, 4th Cross, Indiranagar 560038',
  ];
  /** The planted words as the city too: from the plan requirements, or as typed at onboarding. */
  const inCity = (words: string): [string, ContextInput][] => {
    const b = full(words);
    const reqs = (city: string | null) => ({ ...b.brain.requirements!, city });
    return [
      ['requirements.city', { ...b, brain: { ...b.brain, requirements: reqs(words) } }],
      ['stated city', { ...b, statedCity: words, brain: { ...b.brain, requirements: reqs(null) } }],
    ];
  };
  it.each(REACH)('tatva_ai never carries "%s" as the city (INT-01 AC-2)', (words) => {
    for (const [from, input] of inCity(words)) {
      // The owner reads it back, so it is there to leak.
      expect(buildContext(input, 'self').place?.city, from).toBe(words);
      const c = buildContext(input, 'tatva_ai');
      expect(c.place?.city, from).toBeUndefined();
      expect(JSON.stringify(c), from).not.toContain(words);
    }
  });
  it.each(REACH)('tatva_ai never carries "%s"', (words) => {
    const c = buildContext(full(words), 'tatva_ai');
    expect(carriesContact(words)).toBe(true);
    expect(JSON.stringify(c)).not.toContain(words);
    expect(c.decisions!.map((d) => d.text)).toEqual(['Keep the oak floor']);
  });

  // Written apart from the product's own filter, so a gap in that one still shows here.
  const SCANS = {
    phone: /(?<!\d)[6-9]\d{4}[ -]?\d{5}(?!\d)/,
    email: /[^\s"@]+@[^\s"@]+\.[a-z]{2,}/i,
    pincode: /(?<!\d)[1-9]\d{2} ?\d{3}(?!\d)/,
    home: /\b(?:flat|house|plot|door)\s*(?:no\b|number|#)|\bh\.\s?no\b/i,
    street:
      /\b(?:road|street|marg|gali|lane|nagar|colony|sector|apartments?|vihar|heights|residency|cross)\b/i,
    number: /\b(?:flat|house|plot|door)\s*\d|(?<![\w-])[A-Z]-\d{1,4}\b|#\s?\d/i,
  };
  const hits = (text: string) =>
    Object.entries(SCANS).flatMap(([kind, re]) => (re.test(text) ? [kind] : []));
  it.each(REACH)(
    'no phone, email or address anywhere in tatva_ai for "%s" (INT-01 AC-2)',
    (words) => {
      expect(hits(words)).not.toEqual([]);
      for (const [from, input] of [['notes and plan', full(words)] as const, ...inCity(words)]) {
        // Ids and times are digits that nobody typed.
        const all = JSON.stringify(buildContext(input, 'tatva_ai'))
          .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '')
          .replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g, '');
        expect(all, from).toContain('Keep the oak floor');
        expect(hits(all), from).toEqual([]);
      }
    },
  );

  it.each(['A 30 by 40 feet plot, 2 floors', 'Follow Vastu where practical', '3 bedrooms'])(
    'keeps the ordinary line "%s"',
    (words) => expect(carriesContact(words)).toBe(false),
  );
});

describe('readRequestBrief', () => {
  it('reads what is kept, leaving out a key or a value it does not know', () => {
    expect(readRequestBrief(null)).toBeNull();
    expect(readRequestBrief({})).toBeNull();
    expect(readRequestBrief({ intent: 'renovate' })).toBeNull();
    expect(
      readRequestBrief({ room_focus: 'kitchen', budget_band: 'a_later_band', intent: 'renovate' }),
    ).toEqual({ room_focus: 'kitchen' });
  });
});

describe('UX-05: the answers an installed app receives', () => {
  it('reads back unchanged through the contract, for both audiences', () => {
    const input = base({ requestBrief: { budget_band: '5_to_15l' }, statedCity: 'Pune' });
    for (const audience of ['self', 'tatva_ai'] as const) {
      const sent = buildContext(input, audience);
      expect(sent.place).toEqual({ city: 'Pune' });
      expect(sent.request_brief).toEqual({ budget_band: '5_to_15l' });
      expect(ProjectContext.parse(sent)).toEqual(sent);
    }
  });
});
