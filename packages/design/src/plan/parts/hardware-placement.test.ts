import { describe, expect, it } from 'vitest';
import {
  PartRole,
  PartSpecPart,
  PlanScene,
  partBoxMm,
  type CabinetHardwareLine,
  type CabinetModuleKind,
  type GeometryBBoxMm,
  type PlanCabinetModule,
  type PlanCabinetRun,
  type WardrobeInside,
} from '@tatva/contracts';
import { HARDWARE_CSV_COLUMNS } from '@tatva/contracts';
import { hardwareCsv } from '../../modules/cutlist';
import { runsFromCandidate } from '../../modules/from-candidate';
import { cabinetHardware, drawerRunnerLengthMm } from '../../modules/hardware';
import { GENERIC_HARDWARE, HARDWARE_GENERIC_FIGURES } from '../../modules/hardware-generic';
import {
  MAKER_NOT_CHOSEN,
  linkHardware,
  permissionInForce,
  type HardwareSourceRecord,
} from '../../modules/hardware-link';
import { CABINET_FIGURES as F, MODULE_LIBRARY, moduleSize } from '../../modules/library';
import { analysePlan } from '../analyse';
import { blank, rect, wallAt } from '../fixtures/wet-plans';
import { kitchenLayoutCandidates } from '../kitchen';
import { cabinetRunGeometry, type CabinetRunGeometry } from './cabinet-geometry';
import { compilePart } from './compile';
import { assemblyMeetings } from './contacts';
import { hingeCountGap, moduleHardware } from './hardware-placement';
import { wardrobeRunGeometry } from './wardrobe-geometry';

/** AHS-P04.5: hardware drawn on the cabinet geometry, and the maker link (D-AHS-12). */
const TODAY = '2026-12-12';

const base = (over: Partial<PlanCabinetRun>): PlanCabinetRun => ({
  id: 'r1',
  level_id: 'l1',
  wall_id: 'w1',
  side: 'left',
  tier: 'base',
  start_mm: 0,
  length_mm: 3000,
  modules: [],
  carcass: 'bwp_ply',
  board_mm: 18,
  shutter_finish: null,
  hardware: 'standard',
  ...over,
});

const KINDS = (Object.keys(MODULE_LIBRARY) as CabinetModuleKind[]).filter((k) => k !== 'wardrobe');
const INSIDES: readonly WardrobeInside[] = ['long_hanging', 'double_hanging', 'shelves', 'drawers'];

/** The W3.03 kitchen fixtures: every fitting layout candidate in two rooms. */
function kitchenRuns(): PlanCabinetRun[] {
  const out: PlanCabinetRun[] = [];
  for (const [w, d] of [
    [3_600, 2_400],
    [3_000, 3_000],
  ] as const) {
    const p = rect(blank(), 0, 0, w, d, 'Kitchen', 'kitchen');
    const an = analysePlan(p);
    for (const c of kitchenLayoutCandidates(p, an, p.rooms[0]!.id).candidates)
      if (c.fits) out.push(...runsFromCandidate(c, an, p.levels[0]!.id, `k${out.length}`).runs);
  }
  return out;
}

/** Every module kind at every allowed width, alone in a run, in both hardware grades. */
function kindRuns(): PlanCabinetRun[] {
  const out: PlanCabinetRun[] = [];
  for (const kind of KINDS)
    for (const width of MODULE_LIBRARY[kind].widths_mm)
      for (const hardware of ['standard', 'soft_close'] as const)
        out.push(
          base({
            id: `${kind}_${width}_${hardware}`,
            tier: MODULE_LIBRARY[kind].tier,
            length_mm: width,
            hardware,
            modules: [{ id: 'm1', kind, width_mm: width }],
          }),
        );
  return out;
}

const section = (
  inside: WardrobeInside,
  loft: number,
  width: number,
  id: string,
): PlanCabinetModule => ({
  id,
  kind: 'wardrobe',
  width_mm: width,
  inside,
  ...(loft ? { loft_mm: loft } : {}),
});

/** W3.04 wardrobe runs: every inside, with and without a loft, both widths' column counts. */
function wardrobeRuns(): PlanCabinetRun[] {
  const out: PlanCabinetRun[] = [];
  for (const shutter of ['hinged', 'sliding'] as const)
    for (const width of [450, 800, 1_000])
      for (const loft of [0, 450])
        out.push(
          base({
            id: `w_${shutter}_${width}_${loft}`,
            side: 'right',
            family: 'wardrobe',
            shutter,
            length_mm: width * INSIDES.length,
            modules: INSIDES.map((inside, i) => section(inside, loft, width, `s${i + 1}`)),
          }),
        );
  return out;
}

const geometry = (r: PlanCabinetRun) =>
  r.family === 'wardrobe'
    ? wardrobeRunGeometry(r, { hardware: true })
    : cabinetRunGeometry(r, { hardware: true });

const runParts = (g: ReturnType<typeof geometry>): CabinetRunGeometry => {
  if (!g.parts) throw new Error(JSON.stringify(g.findings));
  return g;
};

const box = (p: PartSpecPart): GeometryBBoxMm => {
  const b = partBoxMm(p)!;
  return [b.min, b.max];
};
const inside = (a: GeometryBBoxMm, b: GeometryBBoxMm) =>
  [0, 1, 2].every((i) => a[0][i]! >= b[0][i]! && a[1][i]! <= b[1][i]!);

const ALL = [...kindRuns(), ...kitchenRuns(), ...wardrobeRuns()];

describe('AHS-P04.5 acceptance 1: drawn counts equal the hardware list', () => {
  it('has kitchen layout fixtures; every module kind is covered alone at every width', () => {
    expect(kitchenRuns().length).toBeGreaterThanOrEqual(4);
    const sized = KINDS.filter((k) => MODULE_LIBRARY[k].widths_mm.length > 0);
    expect(new Set(kindRuns().map((r) => r.modules[0]!.kind)).size).toBe(sized.length);
  });

  it.each(ALL.map((r) => [r.id, r] as const))('%s', (_id, r) => {
    const g = runParts(geometry(r));
    const counts = g.hardware!.counts;
    // `counted` is the hardware list itself, line for line by item.
    const list = new Map<string, number>();
    for (const l of cabinetHardware([r])) list.set(l.item, (list.get(l.item) ?? 0) + l.quantity);
    expect(Object.fromEntries(counts.map((c) => [c.item, c.counted]))).toEqual(
      Object.fromEntries(list),
    );
    for (const c of counts) {
      expect(c.drawn + c.recess + c.not_drawn).toBe(c.counted);
      // Only a sliding track and a sliding shutter's recessed pulls are counted but not drawn.
      const sliding = r.shutter === 'sliding';
      const pulls = sliding ? r.modules.filter((m) => m.kind === 'wardrobe').length : 0;
      const allowed = c.item === 'sliding_track' ? c.counted : c.item === 'handle' ? pulls : 0;
      expect(c.not_drawn, `${r.id} ${c.item}`).toBe(allowed);
    }
    // The parts carry the same numbers: every cup, runner pair, leg and hanger instance.
    const instances = (role: string) =>
      g.parts
        .filter((p) => p.role === role)
        .reduce((a, p) => a + p.ops.reduce((n, o) => (o.op === 'array' ? n * o.n : n), 1), 0);
    const of = (item: string) => counts.find((c) => c.item === item);
    expect(instances('hinge')).toBe(of('hinge')?.counted ?? 0);
    expect(instances('slide')).toBe(2 * (of('drawer_channel')?.counted ?? 0));
    expect(instances('leg')).toBe(of('leg')?.counted ?? 0);
  });

  it('the hardware list and its CSV are unchanged by drawing', () => {
    for (const r of ALL) {
      const before = hardwareCsv(cabinetHardware([r]));
      geometry(r);
      expect(hardwareCsv(cabinetHardware([r]))).toBe(before);
    }
  });

  it('without `hardware` the run output has no hardware and no hardware parts', () => {
    for (const r of kindRuns()) {
      const g = r.family === 'wardrobe' ? wardrobeRunGeometry(r) : cabinetRunGeometry(r);
      if (!g.parts) continue;
      expect('hardware' in g).toBe(false);
      expect(g.parts.some((p) => ['hinge', 'slide', 'leg', 'handle'].includes(p.role))).toBe(false);
    }
  });
});

describe('AHS-P04.5 geometry (doc 20 G-06 to G-08 on the boxes, prompt section 17)', () => {
  it.each(ALL.map((r) => [r.id, r] as const))(
    '%s: no unintended overlap, contacts hold',
    (_id, r) => {
      const g = runParts(geometry(r));
      const boxes = g.parts.map((p) => [p.id, box(p)] as const);
      const roles = new Map(g.parts.map((p) => [p.id, p.role as string]));
      const m = assemblyMeetings(boxes, g.joins, roles, g.parts[0]!.id, {
        intersection_mm3: 1,
        contact_gap_mm: 0.5,
      });
      const hw = new Set(['hinge', 'slide', 'leg', 'handle', 'other']);
      const mine = (id: string) =>
        hw.has(roles.get(id)!) && /(hinges|runners|handle|legs|hangers)$/.test(id);
      // Hardware parts add no overlap and break no declared contact.
      expect(m.overlaps.filter((o) => mine(o.a) || mine(o.b))).toEqual([]);
      expect(m.contacts.filter((c) => mine(c.a) || mine(c.b))).toEqual([]);
      // A hardware part floats only with its whole module (a wall unit set apart from the root).
      const floating = new Set(m.floating);
      for (const id of m.floating.filter(mine))
        expect(floating.has(`${id.split('_')[0]}_side_l`), id).toBe(true);
      expect(g.hardware!.findings.filter((f) => f.severity === 'error')).toEqual([]);
    },
  );

  it('hinge cups lie inside their shutter, on its back face, within its thickness', () => {
    for (const r of ALL) {
      const g = runParts(geometry(r));
      const byId = new Map(g.parts.map((p) => [p.id, p]));
      for (const cup of g.parts.filter((p) => p.role === 'hinge')) {
        const door = byId.get(cup.parent!)!;
        expect(cup.id).toBe(`${door.id}_hinges`);
        expect(door.role).toBe('door');
        expect(inside(box(cup), box(door)), cup.id).toBe(true);
        expect(box(cup)[0][1]).toBe(box(door)[0][1]);
      }
    }
  });

  it('runners lie inside the carcass depth, one each side, as long as the channel', () => {
    for (const r of ALL) {
      const g = runParts(geometry(r));
      for (const s of g.parts.filter((p) => p.role === 'slide')) {
        const m = r.modules.find((x) =>
          g.modules.some((y) => s.id.startsWith(y.prefix) && y.module_id === x.id),
        )!;
        const { depth_mm: D } = moduleSize(m.kind, r.tier, r);
        const [lo, hi] = box(s);
        expect(lo[1]).toBeGreaterThanOrEqual(F.back_mm.value);
        expect(hi[1]).toBeLessThanOrEqual(F.back_mm.value + D);
        expect(hi[1] - lo[1]).toBe(drawerRunnerLengthMm(D));
        expect(s.ops.find((o) => o.op === 'array')).toMatchObject({
          n: 2,
          step: [expect.any(Number), 0, 0],
        });
      }
    }
  });

  it('legs stand on the floor under the carcass and behind the plinth', () => {
    const r = base({
      length_mm: 2_400,
      modules: [
        { id: 'a', kind: 'base', width_mm: 900 },
        { id: 'b', kind: 'drawer_base', width_mm: 600 },
        { id: 'c', kind: 'tall', width_mm: 600 },
        { id: 'd', kind: 'base', width_mm: 300 },
      ],
    });
    const g = runParts(geometry(r));
    for (const l of g.parts.filter((p) => p.role === 'leg')) {
      expect(box(l)[0][2]).toBe(0);
      expect(box(l)[1][2]).toBe(F.leg_height_mm.value);
    }
    expect(g.parts.filter((p) => p.role === 'leg')).toHaveLength(4);
  });

  it('wall units get two hangers each and no legs', () => {
    const r = base({
      tier: 'wall',
      length_mm: 1_200,
      modules: [
        { id: 'a', kind: 'wall', width_mm: 600 },
        { id: 'b', kind: 'wall', width_mm: 600 },
      ],
    });
    const g = runParts(geometry(r));
    expect(g.parts.filter((p) => p.role === 'leg')).toEqual([]);
    expect(g.hardware!.counts.find((c) => c.item === 'wall_hanger')).toMatchObject({
      counted: 4,
      drawn: 4,
    });
  });

  it('kitchen fronts with the AHS-P04.2 recess show their handle as that recess', () => {
    const r = base({ length_mm: 600, modules: [{ id: 'm', kind: 'drawer_base', width_mm: 600 }] });
    const g = runParts(geometry(r));
    expect(g.parts.filter((p) => p.role === 'handle')).toEqual([]);
    expect(g.hardware!.counts.find((c) => c.item === 'handle')).toMatchObject({
      counted: 3,
      recess: 3,
      drawn: 0,
    });
  });

  it('a shutter too thin for the cup gets HW-01 and no cups (count unchanged)', () => {
    const door: PartSpecPart = {
      id: 'door_1',
      role: 'door',
      frame: { at: [2, 584, 2], rot_z_deg: 0 },
      ops: [{ op: 'box', size: [446, 10, 716] }],
      finish_id: null,
      board_mm: 10,
      grain: 'length',
    };
    const side = (id: string, x: number): PartSpecPart => ({
      id,
      role: 'side',
      frame: { at: [x, 16, 0], rot_z_deg: 0 },
      ops: [{ op: 'box', size: [18, 568, 720] }],
      finish_id: null,
      board_mm: 18,
      grain: 'length',
    });
    const r = base({ length_mm: 450, modules: [{ id: 'm', kind: 'base', width_mm: 450 }] });
    const hw = moduleHardware(r, 'm', [side('side_l', 0), side('side_r', 432), door], 100);
    expect(hw.findings.map((f) => `${f.rule} ${f.severity}`)).toEqual(['HW-01 error']);
    expect(hw.parts.some((p) => p.role === 'hinge')).toBe(false);
  });
});

describe('AHS-P04.5 HW-GAP-01 (doc 21 section 6): width against the height rule', () => {
  it('a shutter wider than the common-practice width gets a warning; the count is unchanged', () => {
    const f = hingeCountGap('door_1', 650, 700, 2)!;
    expect(f).toMatchObject({ rule: 'HW-GAP-01', severity: 'warning', part_id: 'door_1' });
    expect(f.message).toContain('650 mm wide');
    expect(f.message).toContain('unchanged');
    expect(hingeCountGap('door_1', 600, 2_000, 4)).toBeNull();
  });

  it('no W3.03 or W3.04 fixture has a hinged leaf that wide today (leaves are 500 mm or less)', () => {
    for (const r of ALL)
      expect(
        runParts(geometry(r)).hardware!.findings.filter((f) => f.rule === 'HW-GAP-01'),
      ).toEqual([]);
  });
});

describe('AHS-P04.5 acceptance 2 and 3: the maker link', () => {
  const lines: CabinetHardwareLine[] = cabinetHardware([
    base({
      length_mm: 1_200,
      modules: [
        { id: 'a', kind: 'base', width_mm: 600 },
        { id: 'b', kind: 'drawer_base', width_mm: 600 },
      ],
    }),
  ]);
  const hinge = lines.find((l) => l.item === 'hinge')!;
  const record = (over: Partial<HardwareSourceRecord> = {}): HardwareSourceRecord => ({
    item: 'hinge',
    description: hinge.description,
    maker_sku: 'TEST-SKU-1',
    source_url: 'https://example.com/hinge',
    read_on: '2026-12-01',
    permission: { allow_display: true, expires_on: null, revoked_at: null },
    ...over,
  });

  it('with no source record every line reads "maker not chosen" and keeps its count', () => {
    const { lines: out, links } = linkHardware(lines, [], TODAY);
    expect(out).toEqual(lines);
    expect(links.every((l) => l.status === MAKER_NOT_CHOSEN && l.maker === null)).toBe(true);
    expect(links.map((l) => l.generic_ref)).toEqual(lines.map((l) => GENERIC_HARDWARE[l.item].ref));
  });

  it('a record in force links its line with source and date; the CSV shows it, same columns', () => {
    const { lines: out, links } = linkHardware(lines, [record()], TODAY);
    const i = lines.indexOf(hinge);
    expect(out[i]).toEqual({ ...hinge, maker_sku: 'TEST-SKU-1' });
    expect(links[i]).toMatchObject({
      status: 'linked',
      maker: { sku: 'TEST-SKU-1', source_url: 'https://example.com/hinge', read_on: '2026-12-01' },
    });
    for (const [k, l] of links.entries())
      if (l.status === 'linked')
        expect(l.maker!.source_url && l.maker!.read_on, `${k}`).toBeTruthy();
    expect(out.map((l) => l.quantity)).toEqual(lines.map((l) => l.quantity));
    const csv = hardwareCsv(out).split('\r\n');
    expect(csv[0]).toBe(HARDWARE_CSV_COLUMNS.join(','));
    expect(csv[i + 1]!.endsWith(',TEST-SKU-1')).toBe(true);
  });

  it.each([
    [
      'expired yesterday',
      { permission: { allow_display: true, expires_on: '2026-12-11', revoked_at: null } },
    ],
    [
      'revoked',
      { permission: { allow_display: true, expires_on: null, revoked_at: '2026-12-10T00:00:00Z' } },
    ],
    [
      'display not allowed',
      { permission: { allow_display: false, expires_on: null, revoked_at: null } },
    ],
    ['no permission', { permission: null }],
    ['no source URL', { source_url: null }],
    ['not https', { source_url: 'http://example.com/hinge' }],
    ['no read date', { read_on: null }],
    ['read in the future', { read_on: '2026-12-13' }],
    ['another description', { description: 'Hinge' }],
  ] as const)('%s: no link, the count stays', (_n, over) => {
    const { lines: out, links } = linkHardware(lines, [record(over)], TODAY);
    expect(out).toEqual(lines);
    expect(links.every((l) => l.status === MAKER_NOT_CHOSEN)).toBe(true);
  });

  it('a permission ending today is still in force; the date must be a calendar day', () => {
    expect(
      permissionInForce({ allow_display: true, expires_on: TODAY, revoked_at: null }, TODAY),
    ).toBe(true);
    expect(() => permissionInForce(null, '12/12/2026')).toThrow(RangeError);
  });
});

describe('AHS-P04.5 generic data (D-AHS-12) and roles (acceptance 4)', () => {
  it('every figure is an estimate with its basis in words, and names no maker', () => {
    for (const [k, f] of Object.entries(HARDWARE_GENERIC_FIGURES)) {
      expect(f.basis, k).toBe('estimate');
      expect(f.note.length, k).toBeGreaterThan(10);
      expect(Number.isInteger(f.value), k).toBe(true);
    }
    for (const g of Object.values(GENERIC_HARDWARE)) expect(g.name).toMatch(/\(generic\)$/);
  });

  it('hinge and slide are already part roles: no enum change, older specs parse as before', () => {
    expect(PartRole.options).toEqual(expect.arrayContaining(['hinge', 'slide', 'handle', 'leg']));
    const old = {
      id: 'door_1',
      role: 'door',
      frame: { at: [0, 0, 0], rot_z_deg: 0 },
      ops: [{ op: 'box', size: [400, 18, 700] }],
      finish_id: null,
      board_mm: 18,
      grain: 'length',
    };
    expect(PartSpecPart.parse(old)).toEqual(old);
  });
});

/** A 3,600 by 3,000 mm room with the run on its top wall, as a compile input scene. */
function sceneOf(r: PlanCabinetRun, room: 'kitchen' | 'bedroom'): PlanScene {
  const p = rect(blank(), 0, 0, 3_600, 3_000, room === 'kitchen' ? 'Kitchen' : 'Bedroom', room);
  const w = wallAt(p, 1_800, 0);
  return PlanScene.parse({
    ...p,
    cabinet_runs: [{ ...r, level_id: p.levels[0]!.id, wall_id: w.id }],
  });
}

describe('AHS-P04.5 compile and goldens', () => {
  it('a 2,400 mm base run with hardware compiles to the frozen program', async () => {
    const r = base({
      id: 'golden',
      length_mm: 2_400,
      modules: [
        { id: 'g1', kind: 'base', width_mm: 600 },
        { id: 'g2', kind: 'drawer_base', width_mm: 600 },
        { id: 'g3', kind: 'sink_base', width_mm: 600 },
        { id: 'g4', kind: 'hob_base', width_mm: 600 },
      ],
    });
    const scene = sceneOf(r, 'kitchen');
    const input = { kind: 'cabinet_run', scene, run_id: 'golden', hardware: true } as const;
    const c = compilePart(input, 'manifold');
    expect(c.job, JSON.stringify(c.findings)).not.toBeNull();
    expect([...new Set(c.findings.map((f) => `${f.rule} ${f.severity}`))].sort()).toEqual([
      'PS-11 warning',
    ]);
    for (let i = 0; i < 10; i++)
      expect(compilePart(input, 'manifold').job!.program).toBe(c.job!.program);
    // Without hardware the program is the AHS-P04.2 one.
    const plain = compilePart({ ...input, hardware: false }, 'manifold').job!.program;
    expect(plain).not.toBe(c.job!.program);
    await expect(c.job!.program).toMatchFileSnapshot(
      './__golden__/cabinet_run_base_2400_hardware.solid-ops.json',
    );
  });

  it('a 1,600 mm hinged wardrobe with drawers and a loft, with hardware, is frozen too', async () => {
    const r = base({
      id: 'goldenw',
      side: 'right',
      family: 'wardrobe',
      shutter: 'hinged',
      length_mm: 1_600,
      modules: [section('drawers', 450, 800, 'g1'), section('long_hanging', 0, 800, 'g2')],
    });
    const input = {
      kind: 'wardrobe_run',
      scene: sceneOf(r, 'bedroom'),
      run_id: 'goldenw',
      hardware: true,
    } as const;
    const c = compilePart(input, 'manifold');
    expect(c.job, JSON.stringify(c.findings)).not.toBeNull();
    expect(c.findings.filter((f) => f.severity === 'error')).toEqual([]);
    await expect(c.job!.program).toMatchFileSnapshot(
      './__golden__/wardrobe_run_1600_hinged_hardware.solid-ops.json',
    );
  });

  it('a 10-module run: placement is fast and fits the part cap; one more module is refused whole', () => {
    const widths = [600, 600, 600, 600, 450, 450, 450, 450, 300, 300];
    const r = base({
      length_mm: widths.reduce((a, b) => a + b, 0),
      modules: widths.map((w, i) => ({
        id: `m${i}`,
        kind: i % 3 === 1 ? 'drawer_base' : 'base',
        width_mm: w,
      })),
    });
    const times: number[] = [];
    let g: ReturnType<typeof cabinetRunGeometry> | null = null;
    for (let i = 0; i < 51; i++) {
      const t0 = performance.now();
      g = cabinetRunGeometry(r, { hardware: true });
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    // One local measurement, not a benchmark: the proposed 2 ms median, asserted loosely.
    expect(times[25]!).toBeLessThan(25);
    // 97 panels and 23 hardware parts: exactly at the 120-part cap (one runner part per stack).
    expect(g!.parts?.length).toBe(120);
    // One more module goes over the cap, and the run is refused whole, never cut short.
    const longer = base({
      length_mm: r.length_mm + 300,
      modules: [...r.modules, { id: 'mx', kind: 'base', width_mm: 300 }],
    });
    const over = cabinetRunGeometry(longer, { hardware: true });
    expect(over.parts).toBeNull();
    expect(over.findings.map((f) => f.rule)).toEqual(['PS-01']);
  });
});
