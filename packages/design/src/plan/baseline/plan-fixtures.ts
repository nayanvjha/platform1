import type { PlanBrief, PlanScene } from '@tatva/contracts';
import {
  applyPlanCommand,
  applyPlanCommands,
  createBlankPlan,
  DEFAULT_BRIEF,
  generatePlans,
  normalisePlanProvenance,
  tracedSource,
} from '../index';

/**
 * The golden plan set (DS-006), shared by `golden.test.ts` (output snapshots) and the PS-01
 * baseline (`run-baseline.ts`), so both always run over the same plans. Pure and deterministic:
 * no clock, network or random input.
 */
const box = () =>
  applyPlanCommand(createBlankPlan('Test'), {
    type: 'add_rect_room',
    x_mm: 0,
    y_mm: 0,
    w_mm: 4_000,
    h_mm: 3_000,
    name: 'Bedroom',
    room_type: 'bedroom',
  });

const BRIEFS: PlanBrief[] = [
  { ...DEFAULT_BRIEF, bedrooms: 1, bathrooms: 1, plot_width_mm: 7_500, plot_depth_mm: 10_000 },
  {
    ...DEFAULT_BRIEF,
    bedrooms: 2,
    bathrooms: 2,
    plot_width_mm: 9_000,
    plot_depth_mm: 12_000,
    extras: ['pooja'],
  },
  {
    ...DEFAULT_BRIEF,
    bedrooms: 3,
    bathrooms: 3,
    plot_width_mm: 9_150,
    plot_depth_mm: 12_200,
    extras: ['pooja', 'utility', 'balcony'],
    kitchen: 'open',
  },
  {
    ...DEFAULT_BRIEF,
    bedrooms: 4,
    bathrooms: 4,
    plot_width_mm: 12_000,
    plot_depth_mm: 15_000,
    extras: ['study', 'store'],
  },
];

function underlayPlan(): PlanScene {
  let p = applyPlanCommand(createBlankPlan('Traced'), {
    type: 'set_underlay',
    underlay: {
      file_name: 'plan.png',
      width_px: 1_000,
      height_px: 800,
      mm_per_px: 10,
      calibrated: false,
      opacity: 0.5,
    },
  });
  p = applyPlanCommand(p, {
    type: 'add_rect_room',
    x_mm: 0,
    y_mm: 0,
    w_mm: 4_000,
    h_mm: 3_000,
    name: 'Bedroom',
    room_type: 'bedroom',
    source: tracedSource(p),
  });
  p = applyPlanCommand(p, {
    type: 'add_wall',
    a: { x: 0, y: 5_000 },
    b: { x: 4_000, y: 5_000 },
    source: 'extracted',
    confidence: 0.7,
  });
  return applyPlanCommand(p, { type: 'calibrate_underlay', factor: 2 });
}

function siteVerifiedPlan(): PlanScene {
  const p = box();
  const claimed: PlanScene = {
    ...p,
    walls: p.walls.map((w) => ({ ...w, length: { ...w.length, source: 'site_verified' } })),
    reviews: [
      {
        step: 'professionally_reviewed',
        by_user_id: null,
        by_name: 'A. Architect',
        at: '2026-11-07T10:00:00.000Z',
        version: 1,
        note: null,
      },
      {
        step: 'site_verified',
        by_user_id: null,
        by_name: 'S. Surveyor',
        at: '2026-11-07T11:00:00.000Z',
        version: 1,
        note: 'Measured with a laser',
      },
    ],
  };
  return normalisePlanProvenance(claimed, 1);
}

export function goldenPlanFixtures(): { name: string; scene: PlanScene; version: number | null }[] {
  const out: { name: string; scene: PlanScene; version: number | null }[] = [
    { name: 'blank', scene: createBlankPlan('Blank'), version: null },
    { name: 'one-room', scene: box(), version: null },
    {
      name: 't-split',
      scene: applyPlanCommand(box(), {
        type: 'add_wall',
        a: { x: 2_000, y: 0 },
        b: { x: 2_000, y: 3_000 },
      }),
      version: null,
    },
    {
      name: 'open-room',
      scene: (() => {
        const p = box();
        return applyPlanCommand(p, { type: 'remove_wall', id: p.walls[0]!.id });
      })(),
      version: null,
    },
  ];
  for (const brief of BRIEFS) {
    const res = generatePlans(brief);
    if (!res.ok) throw new Error(`no plan for ${brief.bedrooms}BHK`);
    for (const v of res.variants)
      out.push({ name: `gen-${brief.bedrooms}bhk-${v.key}`, scene: v.scene, version: null });
  }
  out.push({ name: 'underlay-calibrated', scene: underlayPlan(), version: null });
  const vastu = generatePlans({ ...DEFAULT_BRIEF, vastu: true, facing: 'east', extras: ['pooja'] });
  if (!vastu.ok) throw new Error('no Vastu plan');
  out.push({
    name: 'plot-east-vastu',
    scene: applyPlanCommands(vastu.variants[0]!.scene, [{ type: 'set_name', name: 'East plot' }]),
    version: null,
  });
  out.push({ name: 'site-verified-v1', scene: siteVerifiedPlan(), version: 1 });
  return out;
}
