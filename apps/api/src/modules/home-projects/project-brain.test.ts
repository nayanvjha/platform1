import {
  ProjectBrain,
  type Approval,
  type HomeProjectJob,
  type RequirementRow,
} from '@tatva/contracts';
import { CODE_FINISHES, emptyRequirements, oneRoomScene } from '@tatva/design';
import { describe, expect, it } from 'vitest';
import { buildBrain, type BrainInput } from './project-brain.service';

/** P2.3 (design parity 027): the Project Brain is a pure synthesis over records already read. */

const PID = '11111111-1111-4111-8111-111111111111';
const PLAN = '22222222-2222-4222-8222-222222222222';
const JOB = '33333333-3333-4333-8333-333333333333';
const AT = '2026-12-13T10:05:00.000Z';

const empty: BrainInput = {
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
};

const row = (over: Partial<RequirementRow>): RequirementRow => ({
  key: 'bedrooms',
  label: '3 bedrooms',
  status: 'met',
  reason: 'The plan has 3 bedrooms.',
  evidence: null,
  assumed: false,
  confirmable: false,
  options: [],
  ...over,
});

function planWithOpenRoom() {
  const scene = oneRoomScene('Rao residence', {
    type: 'living',
    length_mm: 4_000,
    width_mm: 3_000,
  });
  const floor = CODE_FINISHES.find((f) => f.surfaces.includes('floor'))!;
  scene.rooms[0] = {
    ...scene.rooms[0]!,
    finishes: { floor: floor.id, wall: null, ceiling: null },
  };
  // A room whose anchor sits outside every closed outline has no size.
  scene.rooms.push({
    id: 'r2',
    level_id: scene.levels[0]!.id,
    name: "Aryan's room",
    type: 'bedroom',
    anchor: { x_mm: 90_000, y_mm: 90_000 },
    finishes: null,
  });
  return { scene, floor };
}

describe('buildBrain', () => {
  it('a project with nothing yet is a real, valid, empty Brain', () => {
    const b = ProjectBrain.parse(buildBrain(empty));
    expect(b.attention).toEqual([]);
    expect(b.asked).toEqual([]);
    expect(b.decisions).toEqual([]);
    expect(b.approvals).toBeNull();
    expect(b.rooms).toEqual([]);
    expect(b.finishes).toEqual([]);
    expect(b.constraints).toEqual([]);
    expect(b.plan_version).toBeNull();
    // Only what was read: no plan, no spine.
    expect(b.sources).toEqual(['requirements', 'decisions']);
  });

  it('puts conflicts first, then open requirements, then rooms with no size', () => {
    const { scene } = planWithOpenRoom();
    const b = ProjectBrain.parse(
      buildBrain({
        ...empty,
        rows: [
          row({ key: 'wish:a', label: 'A reading corner', status: 'open', reason: 'Not shown' }),
          row({}),
          row({
            key: 'parking_cars',
            label: 'Parking for 2 cars',
            status: 'conflict',
            reason: 'This plot cannot fit 4 bedrooms with parking',
          }),
        ],
        plan: { id: PLAN, title: 'Ground floor', version: 7, scene },
      }),
    );
    expect(b.attention.map((a) => [a.kind, a.resolve])).toEqual([
      ['conflict', 'brief'],
      ['open', 'brief'],
      ['room_no_size', 'plan'],
    ]);
    expect(b.attention[2]!.text).toBe("Aryan's room has no size yet");
    expect(b.asked).toHaveLength(3);
    expect(b.plan_version).toBe(7);
    expect(b.sources).toEqual(['requirements', 'decisions', 'plan', 'rooms', 'finishes']);
  });

  it('rooms carry a calculated area and the weakest size state of their walls; finishes group by finish', () => {
    const { scene, floor } = planWithOpenRoom();
    // One wall measured on site, the rest typed: the room is still only estimated.
    scene.walls[0] = {
      ...scene.walls[0]!,
      length: { ...scene.walls[0]!.length, source: 'site_verified' },
    };
    const b = ProjectBrain.parse(
      buildBrain({ ...empty, plan: { id: PLAN, title: 'P', version: 2, scene } }),
    );
    const living = b.rooms.find((r) => r.key === 'r1')!;
    expect(living.evidence).toBe('calculated');
    expect(living.floor_area_mm2).toBeGreaterThan(11_000_000);
    expect(living.size).toBe('estimated');
    const open = b.rooms.find((r) => r.key === 'r2')!;
    expect(open.floor_area_mm2).toBeNull();
    expect(open.size).toBeNull();
    expect(b.finishes.find((f) => f.key === floor.id)).toMatchObject({
      evidence: 'project_provided',
      detail: 'Floor in Living room',
    });
    // What only comes from the plan's style is labelled inferred, never chosen.
    const others = b.finishes.filter((f) => f.key !== floor.id);
    expect(others.length).toBeGreaterThan(0);
    expect(others.every((f) => f.evidence === 'inferred')).toBe(true);
  });

  it('decisions are the person confirmations of requirements that still exist', () => {
    const b = buildBrain({
      ...empty,
      rows: [row({ key: 'wish:a', label: 'A reading corner' })],
      confirmations: [
        { key: 'wish:a', version: 3, by_user_id: PID, by_name: 'Meera', at: AT },
        { key: 'wish:gone', version: 3, by_user_id: PID, by_name: 'Meera', at: AT },
      ],
    });
    expect(b.decisions).toEqual([
      {
        key: 'wish:a',
        source: 'confirmation',
        label: 'A reading corner',
        by_name: 'Meera',
        version: 3,
        at: AT,
        evidence: 'project_provided',
      },
    ]);
  });

  it('a decision the caller asked Tatva AI to remember is listed after the confirmations', () => {
    const b = ProjectBrain.parse(
      buildBrain({
        ...empty,
        remembered: [{ id: JOB, text: 'Keep the old teak door', at: AT }],
      }),
    );
    expect(b.decisions).toEqual([
      {
        key: `remembered:${JOB}`,
        source: 'remembered',
        label: 'Keep the old teak door',
        by_name: null,
        version: null,
        at: AT,
        evidence: 'project_provided',
      },
    ]);
    expect(b.sources).toContain('remembered');
  });

  it('constraints carry their evidence: said is project-provided, assumed is inferred', () => {
    const req = emptyRequirements();
    req.budget = 'comfort';
    req.sources.budget = { kind: 'said', quote: 'mid budget' };
    req.facing = 'east';
    req.sources.facing = { kind: 'assumed', quote: null };
    req.city = 'Gurugram';
    req.sources.city = { kind: 'said', quote: 'Gurugram' };
    const jobs: HomeProjectJob[] = [
      {
        id: JOB,
        title: 'Kitchen and living',
        status: 'active',
        professional_name: 'Sharma Interiors',
        accepted_estimate_version: 2,
        updated_at: AT,
      },
    ];
    const approvals: Approval[] = [];
    const b = ProjectBrain.parse(buildBrain({ ...empty, requirements: req, jobs, approvals }));
    expect(b.constraints).toEqual([
      { key: 'budget', text: 'Budget: Balanced', detail: null, evidence: 'project_provided' },
      { key: 'facing', text: 'Facing: East', detail: null, evidence: 'inferred' },
      { key: 'city', text: 'City: Gurugram', detail: null, evidence: 'project_provided' },
      {
        key: `estimate:${JOB}`,
        text: 'Estimate version 2 accepted',
        detail: 'Sharma Interiors. Kitchen and living',
        evidence: 'project_provided',
      },
    ]);
    expect(b.approvals).toEqual([]);
    expect(b.sources).toEqual(['requirements', 'decisions', 'approvals', 'estimates']);
  });

  it('a brief-only project reads its constraints from the brief', () => {
    const b = buildBrain({
      ...empty,
      brief: {
        home: 'independent_house',
        plot_width_mm: 9_000,
        plot_depth_mm: 12_000,
        facing: 'north',
        bedrooms: 3,
        bathrooms: 2,
        kitchen: 'closed',
        extras: [],
        priorities: [],
        vastu: true,
        budget: 'unknown',
      },
    });
    expect(b.constraints.map((c) => c.key)).toEqual(['plot', 'facing', 'vastu']);
    expect(b.constraints.every((c) => c.evidence === 'project_provided')).toBe(true);
    expect(b.sources[0]).toBe('brief');
  });
});
