import { BrainPanel, type Approval } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { buildPanel, type PanelInput, type PanelQuote } from './brain-panel.rules';

/** INT-07: who sees what on the panel, every line with a source and evidence, and the conflict. */
const PID = '11111111-1111-4111-8111-111111111111';
const JOB = '33333333-3333-4333-8333-333333333333';
const AT_OTHER = '77777777-7777-4777-8777-777777777777';
const AT = '2026-12-23T10:05:00.000Z';
const lakh = 1_00_000_00;

const quote: PanelQuote = {
  job_id: JOB,
  professional_name: 'Shah Interiors',
  version: 1,
  status: 'accepted',
  quote_number: 'QT/2026-27/0004',
  total_paise: 19 * lakh,
  milestones: 4,
  confirmed: 1,
};
const approval = (over: Partial<Approval>): Approval => ({
  id: '44444444-4444-4444-8444-444444444444',
  home_project_id: PID,
  subject_kind: 'plan_version',
  subject_id: PID,
  subject_version: 2,
  scope: 'design',
  decision: 'approved',
  approver_name: 'Asha',
  approver_role: 'homeowner',
  wording_version: 'v1',
  content_hash: 'a'.repeat(64),
  supersedes_id: null,
  backfilled: false,
  decided_at: AT,
  ...over,
});
const input: PanelInput = {
  brain: {
    project: { id: PID, name: 'Rao residence' },
    brief: null,
    requirements: null,
    confirmations: [],
    rows: [],
    plan: null,
    approvals: [
      approval({}),
      approval({ id: '55555555-5555-4555-8555-555555555555', decision: 'rejected' }),
    ],
    jobs: null,
    remembered: null,
    generatedAt: AT,
  },
  role: 'owner',
  requestBrief: { budget_band: '5_to_15l', room_focus: 'kitchen', area_sqft: 120 },
  statedCity: 'Gurugram',
  selections: [
    { id: PID, kind: 'concept', title: 'Warm kitchen', made_with_ai: true },
    { id: JOB, kind: 'product', title: 'Brass tap', made_with_ai: false },
  ],
  notes: [{ id: PID, board_id: JOB, text: 'the light' }],
  quotes: [quote],
  budgetDecisions: [],
  remembered: 3,
  sharedBrief: null,
};
const texts = (p: BrainPanel, key: string) =>
  p.sections.find((s) => s.key === key)?.items.map((i) => i.text) ?? [];

describe('Brain panel (INT-07)', () => {
  it('gives every line a source and evidence, and parses', () => {
    const p = BrainPanel.parse(buildPanel(input));
    const all = p.sections.flatMap((s) => s.items);
    expect(all.length).toBeGreaterThan(8);
    for (const f of all) {
      expect(f.source.label).not.toBe('');
      expect(f.evidence).not.toBe('');
    }
    expect(texts(p, 'decisions')).toEqual([
      'Quote accepted: QT/2026-27/0004',
      'Plan approved, version 2',
    ]);
    expect(texts(p, 'selections')).toEqual([
      'Warm kitchen',
      'Brass tap',
      'Quote QT/2026-27/0004: accepted',
    ]);
    expect(texts(p, 'facts')).toContain('Liked because: the light');
    const concept = p.sections.find((s) => s.key === 'selections')!.items[0]!;
    expect([concept.evidence, concept.detail]).toEqual([
      'generated',
      'Tatva AI concept, not measured',
    ]);
    expect(p.remembered).toEqual({ count: 3 });
  });

  it('names the concept chosen for each room first, once, and the product the member picked', () => {
    const chosen = [
      {
        id: '66666666-6666-4666-8666-666666666666',
        asset_id: PID,
        redesign_version_id: null,
        room_name: 'Kitchen',
        title: 'Warm kitchen',
        at: '2026-12-18T06:00:00.000Z',
      },
    ];
    const p = BrainPanel.parse(
      buildPanel({
        ...input,
        brain: { ...input.brain, chosen },
        selections: [
          ...input.selections.map((s) =>
            s.kind === 'product' ? { ...s, chosen_at: '2026-12-19T06:00:00.000Z' } : s,
          ),
          { id: AT_OTHER, kind: 'concept', title: 'Cool kitchen', made_with_ai: true },
        ],
      }),
    );
    const items = p.sections.find((s) => s.key === 'selections')!.items;
    expect(items.map((i) => [i.text, i.detail]).slice(0, 3)).toEqual([
      [
        'Kitchen: Tatva AI concept chosen, 18 Dec 2026',
        'Warm kitchen. Tatva AI concept, not measured',
      ],
      ['Brass tap', 'Product chosen by you, 19 Dec 2026'],
      ['Cool kitchen', 'Tatva AI concept, not measured. Not chosen'],
    ]);
    expect(items[0]!.evidence).toBe('generated');
    // A product nobody picked says so too; where choices are not kept, nothing is claimed.
    const details = (chosenRooms: typeof chosen | null) =>
      buildPanel({ ...input, brain: { ...input.brain, chosen: chosenRooms } })
        .sections.find((s) => s.key === 'selections')!
        .items.map((i) => i.detail);
    expect(details(chosen)).toContain('Product. Not chosen');
    expect(details([])).toContain('Tatva AI concept, not measured. Not chosen');
    expect(details(null).join()).not.toContain('Not chosen');
    // The professional is told nothing about it.
    const pro = buildPanel({ ...input, role: 'professional', brain: { ...input.brain, chosen } });
    expect(JSON.stringify(pro)).not.toContain('concept chosen');
  });

  it('asks the owner about a quote over the band, until they answer', () => {
    const p = buildPanel(input);
    expect(p.conflicts).toHaveLength(1);
    expect(p.conflicts[0]!.b.text).toBe('The quote: Rs\u00a019,00,000');
    const key = p.conflicts[0]!.key;
    const decided = { key, keep: 'a' as const, text: 'Budget kept.', at: AT };
    expect(buildPanel({ ...input, budgetDecisions: [decided] }).conflicts).toEqual([]);
    expect(
      buildPanel({ ...input, quotes: [{ ...quote, total_paise: 18 * lakh }] }).conflicts,
    ).toEqual([]);
    expect(buildPanel({ ...input, quotes: [{ ...quote, status: 'declined' }] }).conflicts).toEqual(
      [],
    );
    // Only the owner is asked.
    expect(buildPanel({ ...input, role: 'editor' })).toMatchObject({
      conflicts: [],
      can_resolve: false,
    });
  });

  it('a professional sees what was shared, their quote and their job, and nothing else', () => {
    const p = BrainPanel.parse(buildPanel({ ...input, role: 'professional' }));
    const all = JSON.stringify(p);
    for (const hidden of ['15 lakh', 'Gurugram', 'the light', 'Warm kitchen', 'Brass tap', 'Asha'])
      expect(all, hidden).not.toContain(hidden);
    expect(p.remembered).toBeNull();
    expect(p.sections.map((s) => s.key)).toEqual(['facts', 'decisions', 'selections']);
  });
});
