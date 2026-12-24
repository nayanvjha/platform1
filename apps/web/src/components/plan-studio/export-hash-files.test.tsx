// @vitest-environment jsdom
import type { PlanScene } from '@tatva/contracts';
import {
  analysePlan,
  applyPlanCommand,
  boqCsv,
  boqXlsx,
  createBlankPlan,
  ESTIMATE_COPY,
  elevationWallIds,
  estimateView,
  geometryHashLine,
  PLAN_RULES_VERSION,
  planBoq,
  sceneGeometryHash,
  type PlanCommand,
} from '@tatva/design';
import { act, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { EstimateView } from './EstimateView';
import { ExportDialog } from './ExportDialog';
import { ExportHashFlag, useExportHashOn } from './furniture-flag';
import { GetDrawingsDialog } from './GetDrawingsDialog';
import { KitchenConfigurator, CABINET_COPY } from './KitchenConfigurator';
import { PACK_COPY } from './pack/copy';
import { PANEL_COPY, PanelTool } from './PanelTool';
import { PlanStudio } from './PlanStudioClient';
import { parseProjectFile } from './project-file';
import { WardrobeConfigurator, WARDROBE_COPY } from './WardrobeConfigurator';

/** PS-04 AC-8: the files and printed pages this computer makes besides SVG, PNG, IFC and DXF. */
vi.mock('next/dynamic', () => ({
  default: () =>
    function Probe() {
      return <output data-testid="flag">{String(useExportHashOn())}</output>;
    },
}));

const room = (name: string, room_type: 'kitchen' | 'living'): PlanScene =>
  applyPlanCommand(createBlankPlan('Home'), {
    type: 'add_rect_room',
    x_mm: 0,
    y_mm: 0,
    w_mm: 4_000,
    h_mm: 3_000,
    name,
    room_type,
  });
const kitchen = room('Kitchen', 'kitchen');
const living = room('Living', 'living');

const AT = new Date('2026-12-24T10:00:00.000Z');
const blobs: Blob[] = [];
const pages: Document[] = [];
const printed = vi.fn();
const read = (b: Blob) =>
  new Promise<Uint8Array>((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer));
    r.readAsArrayBuffer(b);
  });
const textOf = async (b: Blob) => new TextDecoder().decode(await read(b));

let host: HTMLDivElement;
let root: Root;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const proto = window.HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  proto.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  proto.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  HTMLAnchorElement.prototype.click = () => {};
});
beforeEach(() => {
  blobs.length = 0;
  pages.length = 0;
  printed.mockClear();
  URL.createObjectURL = (b) => {
    blobs.push(b as Blob);
    return 'blob:test';
  };
  URL.revokeObjectURL = () => {};
  vi.spyOn(window, 'open').mockImplementation(() => {
    const document_ = document.implementation.createHTMLDocument();
    pages.push(document_);
    return { document: document_, focus: () => {}, print: printed } as unknown as Window;
  });
  vi.useFakeTimers({ toFake: ['Date'] });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const button = (t: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(t))!;
const press = (t: string) => act(() => button(t).click());
const settle = () => act(() => new Promise<void>((r) => setTimeout(r, 30)));
const show = (on: boolean, node: ReactNode) =>
  act(() => root.render(<ExportHashFlag.Provider value={on}>{node}</ExportHashFlag.Provider>));
const lineFor = async (p: PlanScene) => geometryHashLine(await sceneGeometryHash(p));

/** Each press makes one file; off it is saved in the press, on after the hash is worked out. */
async function files(on: boolean, presses: string[]): Promise<string[]> {
  blobs.length = 0;
  for (const p of presses) {
    const before = blobs.length;
    press(p);
    if (!on) expect(blobs.length, p).toBe(before + 1);
    await vi.waitFor(() => expect(blobs.length, p).toBe(before + 1));
  }
  return Promise.all(blobs.map(textOf));
}

/** On: every file is the off file with one line after it, so no column or row moved. */
function expectLineAdded(off: string[], on: string[], line: string) {
  expect(on).toHaveLength(off.length);
  off.forEach((csv, i) => {
    expect(csv).not.toContain('geometry_hash');
    expect(on[i]).toBe(`${csv}${line}\r\n`);
  });
}

describe('export hash in the other files (PS-04)', () => {
  it('the page puts the switch where every export reads it', () => {
    act(() => root.render(<PlanStudio spatial={{ exportHash: true } as never} />));
    expect(host.querySelector('[data-testid="flag"]')!.textContent).toBe('true');
    act(() => root.render(<PlanStudio />));
    expect(host.querySelector('[data-testid="flag"]')!.textContent).toBe('false');
  });

  it('the plan file and the project file name it, and open again as the same plan', async () => {
    const hash = await sceneGeometryHash(living);
    const make = async (on: boolean) => {
      show(
        on,
        <ExportDialog
          open
          onClose={() => {}}
          plan={living}
          planId="p1"
          status="user_edited"
          has3d={false}
          pro={{ ifc: false, xlsx: false, confirmed: true, exportHash: on }}
        />,
      );
      const out: unknown[] = [];
      for (const name of ['Tatva plan file', 'Download my project']) {
        const before = blobs.length;
        press(name);
        await vi.waitFor(() => expect(blobs.length, name).toBe(before + 1));
        out.push(JSON.parse(await textOf(blobs.at(-1)!)));
      }
      return out;
    };
    const off = await make(false);
    const on = await make(true);
    expect(JSON.stringify(off)).not.toContain('geometry_hash');
    off.forEach((file, i) => {
      expect(on[i]).toEqual({
        ...(file as object),
        geometry_hash: hash,
        rules_version: PLAN_RULES_VERSION,
      });
      const plain = parseProjectFile(file);
      expect(plain.ok).toBe(true);
      expect(parseProjectFile(on[i])).toEqual(plain);
    });
  });

  it('Export dialog: BOQ CSV and XLSX, the BOQ sheet and Quick print', async () => {
    const line = await lineFor(living);
    const dialog = (exportHash: boolean) =>
      show(
        exportHash,
        <ExportDialog
          open
          onClose={() => {}}
          plan={living}
          status="user_edited"
          has3d={false}
          pro={{ ifc: false, xlsx: true, confirmed: true, exportHash }}
        />,
      );
    const boq = () =>
      planBoq(living, {
        generated_at: new Date().toISOString(),
        units: 'metric',
        scaleGate: false,
      });
    for (const on of [false, true]) {
      dialog(on);
      pages.length = 0;
      const [csv] = await files(on, ['BOQ (CSV)']);
      expect(csv).toBe(on ? `${boqCsv(boq())}${line}\r\n` : boqCsv(boq()));
      blobs.length = 0;
      vi.setSystemTime(AT);
      press('BOQ spreadsheet');
      await vi.waitFor(() => expect(blobs).toHaveLength(1));
      const xlsx = await read(blobs[0]!);
      if (on) {
        const zip = new TextDecoder().decode(xlsx);
        expect(zip).toContain(`<dc:description>${line}</dc:description>`);
        expect(zip).toContain('docProps/core.xml');
      } else {
        // The workbook says when it was worked out; waiting moves the fake clock on.
        vi.setSystemTime(AT);
        const want = boqXlsx(boq());
        expect(xlsx).toEqual(want);
      }
      press('BOQ sheet (print)');
      press('Quick print');
      await settle();
      expect(pages).toHaveLength(2);
      for (const page of pages)
        expect(page.body.textContent.includes(line), `switch ${on}`).toBe(on);
    }
    expect(printed).toHaveBeenCalledTimes(4);
  });

  it('the Simple workspace estimate: quantities CSV and sheet', async () => {
    const line = await lineFor(living);
    const view = estimateView(living, null, { units: 'metric' });
    const out: string[][] = [];
    for (const on of [false, true]) {
      show(on, <EstimateView view={view} plan={living} title="Home" onBudget={() => {}} />);
      out.push(await files(on, [ESTIMATE_COPY.download]));
      pages.length = 0;
      press(ESTIMATE_COPY.download_sheet);
      await settle();
      expect(pages[0]!.body.textContent.includes(line)).toBe(on);
    }
    expectLineAdded(out[0]!, out[1]!, line);
  });

  it('cabinet and wardrobe lists', async () => {
    for (const kind of ['kitchen', 'wardrobe'] as const) {
      let latest = kind === 'kitchen' ? kitchen : living;
      function Harness() {
        const [plan, setPlan] = useState(latest);
        const run = (c: PlanCommand | PlanCommand[]) => {
          latest = (Array.isArray(c) ? c : [c]).reduce(applyPlanCommand, plan);
          setPlan(latest);
        };
        const props = {
          plan,
          analysis: analysePlan(plan),
          roomId: plan.rooms[0]!.id,
          units: 'metric' as const,
          run,
          readOnly: false,
        };
        return kind === 'kitchen' ? (
          <KitchenConfigurator {...props} pick="l_shape" />
        ) : (
          <WardrobeConfigurator {...props} />
        );
      }
      const presses =
        kind === 'kitchen'
          ? [CABINET_COPY.schedule, CABINET_COPY.cutList, CABINET_COPY.hardwareCsv]
          : [WARDROBE_COPY.cutList, WARDROBE_COPY.hardwareCsv];
      show(false, <Harness key={kind} />);
      press(kind === 'kitchen' ? CABINET_COPY.design : WARDROBE_COPY.add);
      const off = await files(false, presses);
      show(true, <Harness key={kind} />);
      expectLineAdded(off, await files(true, presses), await lineFor(latest));
    }
  });

  it('panel DXF and schedule', async () => {
    let latest = living;
    function Harness() {
      const [plan, setPlan] = useState(latest);
      return (
        <PanelTool
          plan={plan}
          roomId={plan.rooms[0]!.id}
          wallId={elevationWallIds(living, living.rooms[0]!.id)[0]!}
          run={(c) => {
            latest = (Array.isArray(c) ? c : [c]).reduce(applyPlanCommand, plan);
            setPlan(latest);
          }}
          readOnly={false}
        />
      );
    }
    show(false, <Harness />);
    press(PANEL_COPY.add);
    const off = await files(false, [PANEL_COPY.dxf, PANEL_COPY.schedule]);
    show(true, <Harness />);
    const on = await files(true, [PANEL_COPY.dxf, PANEL_COPY.schedule]);
    const hash = await sceneGeometryHash(latest);
    expect(off[0]).not.toContain('geometry_hash');
    expect(on[0]).toContain(`999\n${geometryHashLine(hash)}\n`);
    // The comment is all that was added: without it the drawing is the off drawing.
    expect(on[0]!.replace(`999\n${geometryHashLine(hash)}\n`, '')).toBe(off[0]);
    expectLineAdded([off[1]!], [on[1]!], geometryHashLine(hash));
  });

  it('the pack dialog print', async () => {
    const line = await lineFor(living);
    for (const on of [false, true]) {
      pages.length = 0;
      act(() =>
        root.render(
          <GetDrawingsDialog
            open
            onClose={() => {}}
            plan={living}
            planId="device-plan-1"
            status="user_edited"
            requirements={null}
            units="metric"
            exportHash={on}
            onMore={() => {}}
          />,
        ),
      );
      press(PACK_COPY['pack.print']);
      await settle();
      expect(pages[0]!.body.textContent.includes(line)).toBe(on);
    }
  });
});
