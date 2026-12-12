import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CabinetCarcass,
  elementSubjectId,
  FinishScheduleFurnitureRow,
  PART_BOARD_KINDS,
  PART_EDGE_BAND_KINDS,
  parseElementSubjectId,
  PartMaterialLink,
  PartSpec,
  PlanCabinetRun,
  type PartFamily,
  type PartSpecPart,
} from '@tatva/contracts';
import { describe, expect, it } from 'vitest';
import { BENCHMARK_HOME } from '../benchmark-home';
import { CODE_FINISHES } from '../finishes';
import { figureBasisProblem } from '../india/sources';
import { partSubjects } from '../spec-subjects';
import { planWithTable } from './__fixtures__/plan-with-table';
import { BOARD_KINDS, EDGE_BAND_KINDS, boardKind } from './board-data';
import { regenerate } from './build';
import { buildPartSpec, generatorFor } from './commands';
import { compilePart, STOCK_BOARD_MM } from './compile';
import {
  CHOOSE_FINISH_LABEL,
  IMAGE_NOT_PERMITTED,
  IMAGE_RIGHT_EXPIRED,
  furnitureScheduleRows,
  materialLinks,
  runMaterialLinks,
  textureRights,
  type MaterialTextureRight,
} from './material-links';
import { specHash } from './spec-hash';
import { wardrobeRunGeometry } from './wardrobe-geometry';

/** AHS-P09.1: part to material and edge-band links (doc 22 section 4, MAT-04). */

const TODAY = '2026-12-12';
const OAK = 'oak-natural';
const ASSET_A = '00000000-0000-4000-8000-00000000000a';
const ASSET_B = '00000000-0000-4000-8000-00000000000b';
const LINE = '00000000-0000-4000-8000-0000000000c1';
const HEX = /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i;

const table = () =>
  buildPartSpec('table', { overall_width: 1200, overall_depth: 600, table_height: 750 }).spec;
/** The dining plan with its table modelled (`table_1`). */
const modelledPlan = () => {
  const scene = planWithTable();
  scene.furniture[0] = { ...scene.furniture[0]!, part_spec: table() };
  return scene;
};
const withFinish = (spec: PartSpec, partId: string, finish_id: string | null): PartSpec => ({
  ...spec,
  parts: spec.parts.map((p) => (p.id === partId ? { ...p, finish_id } : p)),
});
const right = (over: Partial<MaterialTextureRight> = {}): MaterialTextureRight => ({
  finish_id: OAK,
  asset_id: ASSET_A,
  status: 'approved',
  display: true,
  current: true,
  expires_on: null,
  ...over,
});

describe('AHS-P09.1 generic board data (D-AHS-12)', () => {
  it('covers every board and band kind, each value an estimate with a basis', () => {
    expect(BOARD_KINDS.map((b) => b.kind)).toEqual([...PART_BOARD_KINDS]);
    expect(EDGE_BAND_KINDS.map((b) => b.kind)).toEqual([...PART_EDGE_BAND_KINDS]);
    for (const b of [...BOARD_KINDS, ...EDGE_BAND_KINDS]) {
      expect(figureBasisProblem(b.basis)).toBeNull();
      expect(b.basis.source_id).toBe('tatva-assumption');
      expect((b.basis as { reason: string }).reason).toMatch(/^estimate: /);
    }
  });

  it('keeps one thickness list: every board thickness is a PS-10 stock size', () => {
    for (const b of BOARD_KINDS) {
      expect(b.thicknesses_mm.every((t) => STOCK_BOARD_MM.includes(t))).toBe(true);
      expect(b.sheet_mm).toEqual([2_440, 1_220]);
    }
    // The compiler's list is unchanged (PS-10 findings do not move under the goldens).
    expect(STOCK_BOARD_MM).toEqual([3, 4, 6, 9, 12, 15, 16, 18, 19, 25]);
  });

  it('names every carcass kind; mdf stays out of CabinetCarcass (pending)', () => {
    for (const c of CabinetCarcass.options) expect(PART_BOARD_KINDS).toContain(c);
    expect(CabinetCarcass.options).not.toContain('mdf');
    expect(boardKind('mdf').label).toBe('MDF board');
  });
});

describe('AHS-P09.1 contract additions', () => {
  it('an old spec without edge_band parses to itself and hashes unchanged', async () => {
    const spec = table();
    expect(spec.parts.some((p) => 'edge_band' in p)).toBe(false);
    const again = PartSpec.parse(JSON.parse(JSON.stringify(spec)));
    expect(again).toEqual(spec);
    expect(again.parts.some((p) => 'edge_band' in p)).toBe(false);
    expect(await specHash(again)).toBe(await specHash(spec));
  });

  it('accepts an edge band override and refuses a colour code or a fraction of a micrometre', () => {
    const spec = table();
    const top = spec.parts[0]!;
    const ok = { ...top, edge_band: { kind: 'pvc', thickness_um: 800, code: 'EB-12' } };
    expect(PartSpec.safeParse({ ...spec, parts: [ok, ...spec.parts.slice(1)] }).success).toBe(true);
    for (const edge_band of [
      { kind: 'pvc', thickness_um: 800, code: '#a0522d' },
      { kind: 'pvc', thickness_um: 0.8, code: null },
      { kind: 'glue', thickness_um: null, code: null },
      { kind: 'pvc', thickness_um: null, code: null, colour: 'red' },
    ]) {
      const bad = { ...top, edge_band };
      expect(PartSpec.safeParse({ ...spec, parts: [bad, ...spec.parts.slice(1)] }).success).toBe(
        false,
      );
    }
  });

  it('round-trips a per-part element subject id', () => {
    expect(elementSubjectId('table_1', 'top')).toBe('table_1:top');
    expect(elementSubjectId('table_1')).toBe('table_1');
    expect(parseElementSubjectId('table_1:top')).toEqual({
      furniture_id: 'table_1',
      part_id: 'top',
    });
    expect(parseElementSubjectId('table_1')).toEqual({ furniture_id: 'table_1', part_id: null });
    for (const bad of ['table_1:Top', 'a:b:c', ':top', 'table 1', ''])
      expect(parseElementSubjectId(bad)).toBeNull();
    const scene = modelledPlan();
    const subs = partSubjects(scene);
    const piece = scene.furniture.find((f) => f.part_spec)!;
    expect(subs.map((s) => s.id)).toEqual(
      piece.part_spec!.parts.map((p) => elementSubjectId(piece.id, p.id)),
    );
    for (const s of subs) {
      expect(s.kind).toBe('element');
      expect(parseElementSubjectId(s.id)).toEqual({
        furniture_id: piece.id,
        part_id: s.id.split(':')[1],
      });
    }
  });
});

describe('AHS-P09.1 materialLinks', () => {
  it('MAT-04: an expired right hides the texture and keeps the finish and code', () => {
    const spec = withFinish(table(), 'top', OAK);
    const lines = [{ subject_id: 'table_1:top', line_id: LINE, code: 'VEN-OAK-07' }];
    const shown = materialLinks(spec, {
      furniture_id: 'table_1',
      spec_lines: lines,
      textures: [right()],
      today: TODAY,
    })[0]!;
    expect(shown).toMatchObject({
      part_id: 'top',
      face_state: 'finish',
      face_finish: OAK,
      face_code: 'VEN-OAK-07',
      spec_line_id: LINE,
      texture_asset_id: ASSET_A,
      rights_state: 'shown',
      rights_note: null,
    });
    for (const expired of [right({ expires_on: '2026-12-11' }), right({ current: false })]) {
      const link = materialLinks(spec, {
        furniture_id: 'table_1',
        spec_lines: lines,
        textures: [expired],
        today: TODAY,
      })[0]!;
      expect(link).toMatchObject({
        face_finish: OAK,
        face_code: 'VEN-OAK-07',
        texture_asset_id: null,
        rights_state: 'expired',
        rights_note: IMAGE_RIGHT_EXPIRED,
      });
    }
    // The last covered day still shows.
    expect(textureRights(OAK, [right({ expires_on: TODAY })], TODAY).rights_state).toBe('shown');
  });

  it('shows a texture only for an approved or published asset whose right allows display', () => {
    for (const status of ['awaiting_permission', 'research_reference', 'removed'] as const)
      expect(textureRights(OAK, [right({ status })], TODAY)).toEqual({
        texture_asset_id: null,
        rights_state: 'not_permitted',
        rights_note: IMAGE_NOT_PERMITTED,
      });
    expect(textureRights(OAK, [right({ display: false })], TODAY).rights_state).toBe(
      'not_permitted',
    );
    expect(textureRights(OAK, [right({ status: 'published' })], TODAY).rights_state).toBe('shown');
    expect(textureRights(OAK, [right({ finish_id: 'teak' })], TODAY).rights_state).toBe(
      'no_texture',
    );
    expect(textureRights(null, [right()], TODAY).rights_state).toBe('no_texture');
    // One good right among bad ones is picked, by asset id, whatever the input order.
    const two = [right({ asset_id: ASSET_B }), right({ asset_id: ASSET_A, display: false })];
    expect(textureRights(OAK, two, TODAY).texture_asset_id).toBe(ASSET_B);
    expect(textureRights(OAK, [...two].reverse(), TODAY).texture_asset_id).toBe(ASSET_B);
  });

  it('resolves a finish id first, else a code, else "Choose a finish"', () => {
    let spec = withFinish(table(), 'top', OAK);
    spec = withFinish(spec, 'leg_fl', 'LAM-1234');
    spec = withFinish(spec, 'leg_fr', '#ffffff');
    const links = materialLinks(spec, {
      furniture_id: 'table_1',
      spec_lines: [{ subject_id: 'table_1', line_id: LINE, code: 'PIECE-9' }],
    });
    const by = new Map(links.map((l) => [l.part_id, l]));
    expect(by.get('top')).toMatchObject({ face_state: 'finish', face_code: 'PIECE-9' });
    expect(by.get('leg_fl')).toMatchObject({
      face_state: 'code',
      face_finish: null,
      face_code: 'LAM-1234',
      face_label: 'Code LAM-1234',
    });
    // A colour is never a finish or a code; the piece's own line supplies the code.
    expect(by.get('leg_fr')).toMatchObject({ face_state: 'code', face_code: 'PIECE-9' });
    const bare = materialLinks(withFinish(table(), 'leg_fr', '#ffffff'))[0]!;
    expect(bare).toMatchObject({ face_state: 'choose', face_label: CHOOSE_FINISH_LABEL });
    expect(
      materialLinks(withFinish(table(), 'leg_fr', '#ffffff')).find((l) => l.part_id === 'leg_fr'),
    ).toMatchObject({ face_state: 'choose', face_code: null });
  });

  it('defaults the edge band to the face finish; a part may override it', () => {
    const spec = withFinish(table(), 'top', OAK);
    const top = materialLinks(spec)[0]!;
    expect(top.edge_band).toEqual({
      kind: 'match_face',
      thickness_um: null,
      code: null,
      from: 'default',
      finish_id: top.face_finish,
    });
    expect(top.edge_band.finish_id).toBe(OAK);
    const over: PartSpec = {
      ...spec,
      parts: spec.parts.map((p) =>
        p.id === 'top'
          ? { ...p, edge_band: { kind: 'abs', thickness_um: 2_000, code: 'EB-9' } }
          : p,
      ),
    };
    expect(materialLinks(over)[0]!.edge_band).toEqual({
      kind: 'abs',
      thickness_um: 2_000,
      code: 'EB-9',
      from: 'part',
      finish_id: null,
    });
  });

  it('keeps an edge band override through a resize, and reports it when the part goes', () => {
    const spec = table();
    const band = { kind: 'pvc' as const, thickness_um: 1_000, code: null };
    const was: PartSpec = {
      ...spec,
      parts: spec.parts.map((p) => (p.id === 'top' ? { ...p, edge_band: band } : p)),
    };
    const gen = generatorFor('table', was.family_version);
    const { spec: next, dropped } = regenerate(was, { overall_width: 1400 }, gen);
    expect(next.parts.find((p) => p.id === 'top')!.edge_band).toEqual(band);
    expect(next.parts.filter((p) => p.edge_band).length).toBe(1);
    expect(dropped).toEqual([]);
  });

  it('checks a piece board thickness against the stock list (PS-10 basis)', () => {
    const spec = table();
    const odd: PartSpec = {
      ...spec,
      parts: spec.parts.map((p) => (p.id === 'top' ? { ...p, board_mm: 22 } : p)),
    };
    const top = materialLinks(odd)[0]!;
    expect(top).toMatchObject({ board: null, board_mm: 22, board_stock: false });
    expect(materialLinks(spec)[0]!.board_stock).toBe(
      STOCK_BOARD_MM.includes(spec.parts[0]!.board_mm!),
    );
  });
});

describe('AHS-P09.1 runs, fixtures and the schedule', () => {
  const kitchen = (n: number): PlanCabinetRun =>
    PlanCabinetRun.parse({
      id: 'r1',
      level_id: 'l1',
      wall_id: 'w1',
      side: 'left',
      tier: 'base',
      start_mm: 0,
      length_mm: n * 600,
      modules: Array.from({ length: n }, (_, i) => ({
        id: `k${i + 1}`,
        kind: 'base',
        width_mm: 600,
      })),
      carcass: 'hdhmr',
      board_mm: 18,
      shutter_finish: OAK,
      hardware: 'standard',
    });

  it('links every panel of a run: carcass board, shutter finish, stock thickness', () => {
    const links = runMaterialLinks(kitchen(2));
    expect(links.length).toBeGreaterThan(0);
    for (const l of links) {
      PartMaterialLink.parse(l);
      if (['side', 'top', 'bottom', 'shelf', 'rail'].includes(l.role)) {
        expect(l.board).toBe('hdhmr');
        expect(l.board_label).toBe('HDHMR board');
      } else expect(l.board).toBeNull();
      if (l.role === 'door' || l.role === 'front') {
        expect(l).toMatchObject({ face_state: 'finish', face_finish: OAK });
        expect(l.edge_band.finish_id).toBe(OAK);
      }
      if (l.board === 'hdhmr') expect(l.board_stock).toBe(true);
    }
  });

  it('links a 10-module run quickly (proposed 2 ms median; one local measurement)', () => {
    const run = kitchen(10);
    const times: number[] = [];
    for (let i = 0; i < 31; i++) {
      const t = performance.now();
      runMaterialLinks(run);
      times.push(performance.now() - t);
    }
    times.sort((a, b) => a - b);
    // A loose ceiling for shared CI machines; the measured median is in the report.
    expect(times[15]!).toBeLessThan(25);
  });

  it('acceptance 2: every part of every AHS-P04.7 fixture has a link', () => {
    const dir = join(__dirname, 'reference');
    const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
    expect(files.length).toBe(10);
    for (const file of files) {
      const fx = JSON.parse(readFileSync(join(dir, file), 'utf8')) as {
        id: string;
        family: PartFamily | 'wardrobe_run';
        params: Record<string, unknown>;
      };
      let parts: readonly PartSpecPart[];
      let links;
      if (fx.family === 'wardrobe_run') {
        const run = PlanCabinetRun.parse({
          level_id: BENCHMARK_HOME.levels[0]!.id,
          wall_id: 'no-wall',
          side: 'left',
          ...(fx.params.run as object),
        });
        const g = wardrobeRunGeometry(run, { visual: false });
        parts = g.parts!;
        links = runMaterialLinks(run);
      } else {
        const spec = buildPartSpec(fx.family, fx.params as never).spec;
        parts = spec.parts;
        links = materialLinks(spec, { furniture_id: 'piece_1' });
      }
      expect(
        links.map((l) => l.part_id),
        fx.id,
      ).toEqual(parts.map((p) => p.id));
      for (const l of links) {
        PartMaterialLink.parse(l);
        expect(['finish', 'code', 'choose']).toContain(l.face_state);
        if (l.face_state === 'choose') expect(l.face_label).toBe(CHOOSE_FINISH_LABEL);
        else expect(l.face_finish ?? l.face_code).not.toBeNull();
      }
    }
  });

  it('acceptance 3: no colour value in any link or schedule row', () => {
    const scene = modelledPlan();
    const piece = scene.furniture.find((f) => f.part_spec)!;
    piece.part_spec = withFinish(piece.part_spec!, piece.part_spec!.parts[0]!.id, OAK);
    const rows = furnitureScheduleRows(scene, { finishes: CODE_FINISHES });
    expect(rows.length).toBe(piece.part_spec.parts.length);
    for (const r of rows) FinishScheduleFurnitureRow.parse(r);
    expect(rows[0]).toMatchObject({ finish_id: OAK, face_state: 'finish' });
    const links = [
      ...materialLinks(piece.part_spec, { furniture_id: piece.id, textures: [right()] }),
      ...runMaterialLinks(kitchen(3)),
    ];
    expect(JSON.stringify(links)).not.toMatch(HEX);
    expect(JSON.stringify(rows)).not.toMatch(HEX);
    // The finishes themselves carry colours; the links name them only by id.
    expect(CODE_FINISHES.some((f) => HEX.test(f.hex))).toBe(true);
  });

  it('PS-09: a colour value as a finish is an error; an unknown code stays a warning', () => {
    const colour = compilePart(
      { kind: 'spec', spec: withFinish(table(), 'top', '#a0522d') },
      'ts-box',
    );
    expect(colour.job).toBeNull();
    expect(colour.findings).toContainEqual(
      expect.objectContaining({ rule: 'PS-09', severity: 'error', part_id: 'top' }),
    );
    const code = compilePart(
      { kind: 'spec', spec: withFinish(table(), 'top', 'LAM-1234') },
      'ts-box',
    );
    expect(code.job).not.toBeNull();
    expect(code.findings).toContainEqual(
      expect.objectContaining({ rule: 'PS-09', severity: 'warning', part_id: 'top' }),
    );
  });
});
