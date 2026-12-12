import { describe, expect, it } from 'vitest';
import {
  CUT_LIST_COLUMNS,
  DRAFT_CUT_LIST_LABEL,
  type PartFamily,
  type PartSpec,
  type PartSpecParams,
} from '@tatva/contracts';
import { cutListCsv } from '../../modules/cutlist';
import { moduleParts, runParts, sheetCounts } from '../../modules/parts';
import { W3_FIXTURES } from './__fixtures__/w3-runs';
import { specRuleFindings } from './checks';
import { buildPartSpec } from './commands';
import { freeCabinetFamily, freeCabinetRun, freeCabinetSize } from './families/free-cabinet';
import { materialLinks } from './material-links';
import {
  NOT_INCLUDED_ERRORS,
  PLAN_CUT_LIST_HEADERS,
  planCutListCsv,
  type CutListPiece,
} from './plan-cut-list';
import { quantityLines } from './quantities';
import { EDGES_NOT_RECORDED_NOTE, specCutList, specToCabinetParts } from './spec-parts';

const build = (family: PartFamily, params: PartSpecParams) => buildPartSpec(family, params).spec;
const TABLE = build('table', { overall_width: 1200, overall_depth: 600, table_height: 750 });
const SHELF = build('shelf_unit', {
  overall_width: 900,
  overall_depth: 300,
  overall_height: 1800,
  shelves: 6,
});
const DESK = build('desk', { pedestal: 'right', drawers: 2 });
const STORAGE = build('storage', {
  overall_width: 900,
  overall_depth: 450,
  overall_height: 1200,
  drawers: 3,
});
const CABINET = build('free_cabinet', { overall_width: 600 });
const PIECES: [string, PartSpec][] = [
  ['table', TABLE],
  ['shelf', SHELF],
  ['desk', DESK],
  ['storage', STORAGE],
  ['cabinet', CABINET],
  ['chair', build('chair', {})],
  ['coffee', build('table', { overall_width: 1200, overall_depth: 600, table_height: 450 })],
];
const piece = (object_id: string, spec: PartSpec): CutListPiece => ({
  object_id,
  spec,
  links: materialLinks(spec),
});
const sections = (csv: string) => csv.split('\r\n\r\n');

describe('AHS-P09.3 spec-derived cut list rows', () => {
  it('table: the top is one board row and the legs go to the section for parts that are not sheet goods', () => {
    const c = specCutList('t1', TABLE, materialLinks(TABLE));
    expect(c.parts).toHaveLength(1);
    expect(c.parts[0]).toMatchObject({
      run_id: 't1',
      module_id: 'top',
      name: 'top',
      thickness_mm: 25,
      length_mm: 1200,
      width_mm: 600,
      quantity: 1,
      grain: 'length',
    });
    expect(c.other.map((o) => [o.role, o.size_mm, o.quantity])).toEqual(
      Array.from({ length: 4 }, () => ['leg', [725, 50, 50], 1]),
    );
    const csv = planCutListCsv([], [piece('t1', TABLE)], 'all');
    const [board, other] = sections(csv);
    expect(board).not.toContain('leg');
    expect(other).toContain('Not sheet goods\r\npiece,part,role,size_1_mm');
    expect(other!.match(/,leg,/g)).toHaveLength(4);
  });

  it('a shelf unit with 6 shelves gives quantity 6 on one row', () => {
    const shelves = specToCabinetParts('s1', SHELF, materialLinks(SHELF)).filter(
      (r) => r.name === 'shelf',
    );
    expect(shelves).toHaveLength(1);
    expect(shelves[0]!.quantity).toBe(6);
    expect(shelves[0]!.module_id.split(' ')).toEqual([1, 2, 3, 4, 5, 6].map((i) => `shelf_${i}`));
  });

  it('acceptance 1: scope runs is the W3.03 cut list byte for byte on every W3.03 and W3.04 fixture', () => {
    expect(W3_FIXTURES.length).toBeGreaterThan(30);
    const pieces = PIECES.map(([id, s]) => piece(id, s));
    for (const run of W3_FIXTURES) {
      const want = cutListCsv(runParts(run));
      expect(planCutListCsv([run]), run.id).toBe(want);
      expect(planCutListCsv([run], pieces, 'runs'), run.id).toBe(want);
    }
    expect(planCutListCsv(W3_FIXTURES, pieces)).toBe(cutListCsv(W3_FIXTURES.flatMap(runParts)));
  });

  it('scope all keeps the run rows first, unchanged, then the piece rows, in the same columns', () => {
    const runs = W3_FIXTURES.slice(0, 3);
    const csv = planCutListCsv(runs, [piece('t1', TABLE)], 'all');
    const runCsv = cutListCsv(runs.flatMap(runParts));
    expect(csv.startsWith(`"${DRAFT_CUT_LIST_LABEL}"\r\n${runCsv}`)).toBe(true);
    expect(sections(csv)[0]!.split('\r\n').at(-1)).toMatch(/^t1,top,top,/);
  });

  it('acceptance 2: board area over the piece rows equals Q-BOARD-AREA for the same piece', () => {
    for (const [id, spec] of PIECES) {
      const links = materialLinks(spec);
      const rows = specToCabinetParts(id, spec, links);
      const area = quantityLines({ kind: 'piece', object_id: id, spec }, links, {
        plan_version: 1,
        spec_hash: 'a'.repeat(64),
      }).filter((l) => l.formula_id === 'Q-BOARD-AREA' && l.status === 'estimate');
      expect(
        area.map((l) => [l.subject, l.quantity]),
        id,
      ).toEqual(
        sheetCounts(rows).map((s) => [`${s.material}, ${s.thickness_mm} mm`, s.parts_area_m2]),
      );
      const mm2 = rows.reduce((t, r) => t + r.length_mm * r.width_mm * r.quantity, 0);
      const m2 = area.reduce((t, l) => t + l.quantity!, 0);
      expect(Math.abs(m2 - mm2 / 1e6), id).toBeLessThan(0.001 * Math.max(1, area.length));
    }
  });

  it('acceptance 3: every scope all export carries the draft label, with or without pieces', () => {
    for (const pieces of [[], PIECES.map(([id, s]) => piece(id, s))])
      for (const runs of [[], W3_FIXTURES.slice(0, 2)])
        expect(planCutListCsv(runs, pieces, 'all').split('\r\n')[0]).toBe(
          `"${DRAFT_CUT_LIST_LABEL}"`,
        );
  });

  it('acceptance 4: no machining field (boring, toolpath, CNC) in any column or cell', () => {
    const machining = /bor(e|ing)|toolpath|cnc|g-?code|drill|nest|machin|dxf/i;
    for (const h of [...CUT_LIST_COLUMNS, ...PLAN_CUT_LIST_HEADERS])
      expect(h).not.toMatch(machining);
    const csv = planCutListCsv(
      W3_FIXTURES,
      PIECES.map(([id, s]) => piece(id, s)),
      'all',
    );
    expect(csv).not.toMatch(machining);
    // No price column either (D-AHS-12): no money word in any header.
    expect(PLAN_CUT_LIST_HEADERS.join(',')).not.toMatch(/price|rate|cost|amount|rs|inr/i);
  });

  it('a free cabinet that is its generator output uses the cabinet cut list, edge flags included', () => {
    const c = specCutList('fc', CABINET, materialLinks(CABINET));
    expect(c.cabinet).toBe(true);
    expect(c.parts.some((r) => Object.values(r.edges).some(Boolean))).toBe(true);
    const { params } = freeCabinetFamily.resolve(CABINET.params);
    const run = freeCabinetRun(params!);
    expect(c.parts).toEqual(
      moduleParts(run, run.modules[0]!, freeCabinetSize(params!)).map((r) => ({
        ...r,
        run_id: 'fc',
      })),
    );
    expect(c.notes.map((n) => n.note)).not.toContain(EDGES_NOT_RECORDED_NOTE);
  });

  it('a family piece says its banded edges are not recorded, and an edge band set on a part is a note', () => {
    const banded: PartSpec = {
      ...TABLE,
      parts: TABLE.parts.map((p) =>
        p.id === 'top' ? { ...p, edge_band: { kind: 'pvc', thickness_um: 2000, code: null } } : p,
      ),
    };
    const c = specCutList('t1', banded, materialLinks(banded));
    expect(c.parts[0]!.edges).toEqual({ l1: false, l2: false, w1: false, w2: false });
    expect(c.notes.map((n) => [n.part_id, n.note])).toEqual([
      ['', EDGES_NOT_RECORDED_NOTE],
      ['top', 'Edge band pvc, 2 mm thick; which edges carry it is to be confirmed.'],
    ]);
  });

  it('a cut-out or bevel is a note in words, never a size; a drawer box hollow is not a cut-out', () => {
    const top = TABLE.parts.find((p) => p.id === 'top')!;
    const cut: PartSpec = {
      ...TABLE,
      parts: TABLE.parts.map((p) =>
        p.id === 'top'
          ? {
              ...p,
              ops: [
                ...top.ops,
                { op: 'cut_cyl', at: [600, 300, 0], r: 30, h: 25, axis: 'z' },
                { op: 'bevel', edges: 'top_rim', r: 3 },
              ],
            }
          : p,
      ),
    };
    const notes = specCutList('t1', cut).notes.filter((n) => n.part_id === 'top');
    expect(notes.map((n) => n.note)).toEqual([
      'Round cut-out, size and position to be confirmed by the maker.',
      'Bevelled or rounded edges, to be confirmed by the maker.',
    ]);
    for (const n of notes) expect(n.note).not.toMatch(/\d/);
    const desk = specCutList('d1', DESK, materialLinks(DESK));
    expect(desk.notes.filter((n) => n.part_id.endsWith('_box'))).toEqual([]);
  });

  it('a piece with a layer 1 error gives no rows and is listed as not included', () => {
    const broken: PartSpec = { ...TABLE, params: { ...TABLE.params, overall_width: 99_999 } };
    expect(specRuleFindings('bad', broken).some((f) => f.severity === 'error')).toBe(true);
    const csv = planCutListCsv([], [piece('bad', broken), piece('t1', TABLE)], 'all');
    expect(sections(csv)[0]).not.toMatch(/^bad,/m);
    expect(csv).not.toMatch(/^bad,(?!Not included)/m);
    expect(csv).toContain(`Not included\r\npiece,reason\r\nbad,${NOT_INCLUDED_ERRORS}\r\n`);
    expect(sections(csv)[0]).toMatch(/^t1,top,/m);
  });

  it('performance: 10 runs and 20 pieces in under 50 ms (median)', () => {
    const runs = W3_FIXTURES.slice(0, 10);
    const pieces = Array.from({ length: 20 }, (_, i) => {
      const [id, s] = PIECES[i % PIECES.length]!;
      return piece(`${id}_${i}`, s);
    });
    planCutListCsv(runs, pieces, 'all');
    const times: number[] = [];
    for (let i = 0; i < 11; i++) {
      const t = performance.now();
      planCutListCsv(runs, pieces, 'all');
      times.push(performance.now() - t);
    }
    times.sort((a, b) => a - b);
    expect(times[5]!).toBeLessThan(50);
  });
});
