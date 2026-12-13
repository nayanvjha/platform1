import { PlanScene } from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { placeModules, runAxis } from '../modules/geometry';
import { bedroomCase, kitchenCase, livingCase, PICTURE_FRAME } from './bench-ie/picture-cases';
import { analysePlan } from './analyse';
import { furnitureFootprint } from './furniture/clearance';
import {
  numberWords,
  PICTURE_PROMPT_COMPILER,
  pictureInstruction,
  pictureRunStandIns,
  sizeWords,
  type PictureInstruction,
} from './picture-prompt';

// AHS-P07.2: the picture prompt compiler on three bench-ie-v0 rooms (acceptance 1 to 4).

const compile = (c: ReturnType<typeof bedroomCase>, maxChars?: number) =>
  pictureInstruction(c.plan, c.camera, { frame: PICTURE_FRAME, maxChars });

const GOLDEN = {
  bedroom:
    'This is a master bedroom in an Indian home. The floor is Natural oak laminate, the walls are ' +
    'Warm ivory paint and the ceiling is White plaster. In the middle, a built-in wardrobe with ' +
    'three sliding doors, about one point eight metres wide and about two point two metres tall, ' +
    'with Matt white laminate shutters. On the right, a bed about two metres long.',
  kitchen:
    'This is a kitchen in an Indian home. The floor is Kota stone, the walls are White plaster and ' +
    'the ceiling is White plaster. In the middle, a kitchen run of three base cabinets, about one ' +
    'point eight metres long, with Ash veneer shutters.',
  living:
    'This is a living room in an Indian home. The floor is White marble and the walls are ' +
    'Restrained olive paint. On the left, a sofa about two point one metres long. In the middle, a ' +
    'dining table about one point two metres long, finished in Honey teak.',
};

const SIZE_PHRASE = /about [a-z ]+? (?:centimetres|metres?)\b/g;

function traceable(r: PictureInstruction) {
  const byId = new Map(r.facts.map((f) => [f.id, f]));
  for (const s of r.sentences) {
    expect(s.fact_ids.length).toBeGreaterThan(0);
    for (const id of s.fact_ids) expect(byId.has(id), id).toBe(true);
    const sizeWordsHere = s.fact_ids.map((id) => byId.get(id)!).filter((f) => f.kind === 'size');
    for (const phrase of s.text.match(SIZE_PHRASE) ?? []) {
      const f = sizeWordsHere.find((x) => x.words === phrase);
      expect(f, `${phrase} in "${s.text}"`).toBeDefined();
      expect(sizeWords(f!.value!)).toBe(phrase);
    }
    for (const f of s.fact_ids.map((id) => byId.get(id)!).filter((x) => x.kind === 'count'))
      expect(s.text).toContain(numberWords(f.value!));
  }
}

describe('AHS-P07.2 size words (the fixed rounding rule)', () => {
  it.each([
    [10, 'about ten centimetres'],
    [149, 'about ten centimetres'],
    [640, 'about sixty centimetres'],
    [949, 'about ninety centimetres'],
    [950, 'about one metre'],
    [1_000, 'about one metre'],
    [1_149, 'about one point one metres'],
    [1_150, 'about one point two metres'],
    [2_000, 'about two metres'],
    [12_345, 'about twelve point three metres'],
  ])('%i mm reads "%s"', (mm, w) => expect(sizeWords(mm)).toBe(w));

  it('counts as words', () => {
    expect([0, 3, 19, 20, 42, 105].map(numberWords)).toEqual([
      'zero',
      'three',
      'nineteen',
      'twenty',
      'forty two',
      'one hundred and five',
    ]);
  });
});

describe('AHS-P07.2 picture prompt on bench-ie-v0 rooms', () => {
  it('golden texts match byte for byte (acceptance 1)', async () => {
    expect((await compile(bedroomCase())).text).toBe(GOLDEN.bedroom);
    expect((await compile(kitchenCase())).text).toBe(GOLDEN.kitchen);
    expect((await compile(livingCase())).text).toBe(GOLDEN.living);
  });

  it('is deterministic and carries its compiler version', async () => {
    for (const make of [bedroomCase, kitchenCase, livingCase]) {
      const a = await compile(make());
      const b = await compile(make());
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
      expect(a.compiler_version).toBe(PICTURE_PROMPT_COMPILER);
      expect(a.warnings).toEqual([]);
      expect(a.trimmed).toBe(false);
    }
  });

  it('every sentence lists a fact id; every size and count word traces to a fact (acceptance 2)', async () => {
    for (const make of [bedroomCase, kitchenCase, livingCase]) traceable(await compile(make()));
    const t = await compile(livingCase());
    const spec = livingCase().plan.furniture.find((f) => f.id === 'table_1')!;
    expect(t.facts.find((f) => f.id === 'size:table_1:length')?.value).toBe(
      Math.max(spec.size.width_mm, spec.size.depth_mm),
    );
    expect(t.facts.some((f) => f.kind === 'spec')).toBe(true);
    expect(t.facts.find((f) => f.id === 'finish:table_1:teak-honey')?.ref).toBe('teak-honey');
  });

  it('holds no digit, so no measurement pattern can match (acceptance 3)', async () => {
    for (const make of [bedroomCase, kitchenCase, livingCase]) {
      const r = await compile(make());
      expect(r.text).not.toMatch(/\d/);
      expect(r.text.length).toBeLessThan(4_000);
    }
  });

  it('a changed finish changes the text and the facts (acceptance 4)', async () => {
    const a = await compile(livingCase('teak-honey'));
    const b = await compile(livingCase('walnut-dark'));
    expect(b.text).not.toBe(a.text);
    expect(b.text).toContain('finished in Dark walnut');
    expect(b.facts.map((f) => f.id)).toContain('finish:table_1:walnut-dark');
    expect(b.facts.map((f) => f.id)).not.toContain('finish:table_1:teak-honey');
    // The part spec hash moves with the finish too.
    const spec = (r: PictureInstruction) =>
      r.facts.filter((f) => f.kind === 'spec').map((f) => f.id);
    expect(spec(b)).not.toEqual(spec(a));
  });

  it('a piece behind the camera is absent', async () => {
    const r = await compile(bedroomCase());
    expect(r.text).not.toContain('chair');
    expect(r.facts.some((f) => f.ref === 'chair_behind')).toBe(false);
    // Turned round, the camera sees the chair and not the wardrobe.
    const c = bedroomCase();
    const eye = { x_mm: 2_100, y_mm: 1_200, z_mm: 1_500 };
    const back = await compile({ ...c, camera: { ...c.camera, eye, target: eye, yaw_deg: 0 } });
    expect(back.facts.map((f) => f.id)).toContain('piece:chair_behind');
    expect(back.facts.map((f) => f.id)).not.toContain('run:wr_1');
  });

  it('never uses member text: room names and piece labels are ignored', async () => {
    const c = bedroomCase();
    const renamed = PlanScene.parse({
      ...c.plan,
      rooms: c.plan.rooms.map((r) => ({ ...r, name: 'Ravi room 2' })),
      furniture: c.plan.furniture.map((f) => ({ ...f, item: { ...f.item, label: 'Grandma 3' } })),
    });
    expect((await compile({ ...c, plan: renamed })).text).toBe(GOLDEN.bedroom);
  });

  it('leaves out a finish that does not resolve (W3.01 code text) and says so', async () => {
    const c = kitchenCase();
    const plan = PlanScene.parse({
      ...c.plan,
      cabinet_runs: c.plan.cabinet_runs!.map((r) => ({ ...r, shutter_finish: 'LAM-0001' })),
    });
    const r = await compile({ ...c, plan });
    expect(r.text).not.toContain('shutters');
    expect(r.text).not.toMatch(/\d/);
    expect(r.warnings).toEqual(['finish_unresolved:LAM-0001']);
  });

  it('drops whole trailing sentences to stay under the cap, never cutting one', async () => {
    const full = await compile(bedroomCase());
    const cap = full.sentences
      .slice(0, 3)
      .map((s) => s.text)
      .join(' ').length;
    const r = await compile(bedroomCase(), cap);
    expect(r.trimmed).toBe(true);
    expect(r.sentences).toEqual(full.sentences.slice(0, 3));
    expect(r.text.length).toBeLessThanOrEqual(cap);
    expect(r.facts.some((f) => f.ref === 'bed_1')).toBe(false);
  });

  it('a run stand-in box covers exactly its module footprint', () => {
    const { plan } = bedroomCase();
    const an = analysePlan(plan);
    const run = plan.cabinet_runs![0]!;
    const mods = placeModules(run, runAxis(run, an));
    const boxes = pictureRunStandIns(plan, plan.levels[0]!.id);
    expect(boxes).toHaveLength(mods.length);
    const key = (ps: readonly { x: number; y: number }[]) =>
      ps
        .map((p) => `${Math.round(p.x)},${Math.round(p.y)}`)
        .sort()
        .join(' ');
    boxes.forEach((b, i) => expect(key(furnitureFootprint(b))).toBe(key(mods[i]!.poly)));
  });

  it('a room with twenty pieces compiles quickly (median, local)', async () => {
    const c = livingCase();
    const extra = Array.from({ length: 18 }, (_, i) => ({
      ...c.plan.furniture.find((f) => f.id === 'sofa_1')!,
      id: `stool_${i}`,
      category: 'stool',
      x_mm: 600 + (i % 6) * 700,
      y_mm: 600 + Math.floor(i / 6) * 700,
      size: { ...c.plan.furniture[1]!.size, width_mm: 400, depth_mm: 400, height_mm: 450 },
    }));
    const plan = PlanScene.parse({ ...c.plan, furniture: [...c.plan.furniture, ...extra] });
    expect(plan.furniture).toHaveLength(20);
    const times: number[] = [];
    for (let i = 0; i < 15; i++) {
      const t0 = performance.now();
      await pictureInstruction(plan, c.camera, { frame: PICTURE_FRAME });
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    const median = times[7]!;
    // The proposed target is 5 ms; the measured local median is in the AHS-P07.2 report.
    expect(median).toBeLessThan(50);
  });
});
