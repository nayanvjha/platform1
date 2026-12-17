import { PartSpecProposal, PlanScene, type PartProposalResult } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { applyPlanCommands } from '../commands';
import { createBlankPlan } from '../model';
import { applyPartCommand } from './commands';
import { partDiff } from './proposal';
import { partAssistError, safePartQuestion, showPartProposal } from './proposal-review';
import { specHash } from './spec-hash';

/** AHS-P08.4: the rule the web panel and the phone share. Every name is a TEST FIXTURE. */

const STEP1 = {
  overall_width: 1200,
  overall_depth: 600,
  table_height: 450,
  top_thickness: 25,
  leg_section: 50,
  leg_centre_offset: 50,
};

function plan(): PlanScene {
  const p = applyPlanCommands(createBlankPlan('Dining flat'), [
    {
      type: 'add_rect_room',
      x_mm: 0,
      y_mm: 0,
      w_mm: 5_000,
      h_mm: 4_000,
      name: 'Dining',
      room_type: 'living',
    },
  ]);
  const withTable = PlanScene.parse({
    ...p,
    display_units: 'metric',
    furniture: [
      {
        id: 'table_1',
        level_id: p.levels[0]!.id,
        item: { kind: 'generic', ref: 'dining_table', variant_ref: null, label: 'Table' },
        category: 'dining_table',
        x_mm: 2_500,
        y_mm: 2_000,
        rotation_deg: 0,
        size: {
          width_mm: 1_200,
          depth_mm: 600,
          height_mm: 750,
          source: 'generic_standard',
          note: null,
        },
        elevation_mm: 0,
        front_access: 'none',
        floor_layer: false,
        layer_id: null,
        locked: false,
      },
    ],
  });
  return applyPartCommand(withTable, {
    type: 'set_part_spec',
    furniture_id: 'table_1',
    family: 'table',
    params: STEP1,
  });
}

async function proposed(scene: PlanScene, objectId = 'table_1') {
  const spec = applyPartCommand(scene, {
    type: 'edit_part_params',
    furniture_id: 'table_1',
    params: { overall_width: 1500 },
  }).furniture[0]!.part_spec!;
  const proposal = PartSpecProposal.parse({
    proposal_id: '00000000-0000-4000-8000-0000000000a1',
    plan_id: '00000000-0000-4000-8000-0000000000b1',
    base_version: 2,
    object_id: objectId,
    spec,
    spec_hash: await specHash(spec),
    diff: partDiff(scene.furniture[0]!.part_spec, spec),
    missing: [],
    expires_at: '2026-12-20T00:00:00.000Z',
  });
  return { kind: 'proposal', proposal, summary: 'Table: wider.' } satisfies Extract<
    PartProposalResult,
    { kind: 'proposal' }
  >;
}

describe('showPartProposal (AHS-P08.4)', () => {
  it('runs the proposal on a copy and says the change in code, never touching the plan', async () => {
    const scene = plan();
    const before = JSON.stringify(scene);
    const shown = showPartProposal(scene, await proposed(scene), 'metric');
    expect(shown?.command.type).toBe('edit_part_params');
    expect(shown?.lines.join(' ')).toMatch(/1,?200 mm to 1,?500 mm/);
    expect(JSON.stringify(scene)).toBe(before);
  });

  it('is null when the piece is gone', async () => {
    const scene = plan();
    const gone = applyPlanCommands(scene, [{ type: 'remove_furniture', id: 'table_1' }]);
    expect(showPartProposal(gone, await proposed(scene), 'metric')).toBeNull();
  });
});

describe('partAssistError and safePartQuestion (AHS-P08.4)', () => {
  it('maps the API answers to the closed set', () => {
    expect(partAssistError(0, '')).toBe('offline');
    expect(partAssistError(409, 'DESIGN_VERSION_CONFLICT')).toBe('conflict');
    expect(partAssistError(409, 'PART_PROPOSAL_EXPIRED')).toBe('expired');
    expect(partAssistError(422, 'PART_CHECKS_FAILED')).toBe('checks_failed');
    expect(partAssistError(429, 'RATE_LIMITED')).toBe('limit');
    expect(partAssistError(404, 'NOT_FOUND')).toBe('unavailable');
    expect(partAssistError(503, 'AI_DISABLED')).toBe('unavailable');
    expect(partAssistError(500, 'X')).toBe('failed');
  });

  it('never lets a number through a question', () => {
    expect(safePartQuestion('Which side?', 'fixed')).toBe('Which side?');
    expect(safePartQuestion('Do you mean 1800?', 'fixed')).toBe('fixed');
  });
});
