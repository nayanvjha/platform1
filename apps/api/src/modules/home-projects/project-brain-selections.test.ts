import { BrainSource, ProjectBrain } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { buildBrain, type BrainInput } from './project-brain.service';

/** INT-02 FR-6: one fact per chosen room, marked generated, with no name an installed app refuses. */
const base: BrainInput = {
  project: { id: '0a4de6e1-0001-4000-8000-000000000001', name: 'My home' },
  brief: null,
  requirements: null,
  confirmations: [],
  rows: [],
  plan: null,
  approvals: [],
  jobs: [],
  remembered: null,
  generatedAt: '2026-12-18T10:00:00.000Z',
};
const chosen = [
  {
    id: '0a4de6e1-0002-4000-8000-000000000001',
    asset_id: '0a4de6e1-0003-4000-8000-000000000001',
    redesign_version_id: null,
    room_name: 'Living room',
    title: 'Modern warm',
    at: '2026-12-18T09:00:00.000Z',
  },
];

describe('Project Brain: chosen Tatva AI pictures', () => {
  it('adds one generated fact per chosen room and no new source', () => {
    const b = ProjectBrain.parse(buildBrain({ ...base, chosen }));
    expect(b.finishes).toEqual([
      {
        key: 'ai_selection:0a4de6e1-0002-4000-8000-000000000001',
        text: 'Living room: Tatva AI concept chosen, 18 Dec 2026',
        detail: 'Modern warm. Tatva AI concept, not measured',
        evidence: 'generated',
      },
    ]);
    expect(b.approvals).toEqual([]);
    expect(b.sources).toEqual(buildBrain(base).sources);
    // The names installed apps know. A new one would fail their whole read.
    expect(BrainSource.options).toEqual([
      'brief',
      'requirements',
      'decisions',
      'approvals',
      'plan',
      'rooms',
      'finishes',
      'estimates',
      'remembered',
    ]);
  });
  it('is the same as before when nothing is chosen or the switch is off', () => {
    expect(buildBrain({ ...base, chosen: null })).toEqual(buildBrain(base));
  });
});
