// @vitest-environment jsdom
import { applyPlanCommand, createBlankPlan, sceneGeometryHash } from '@tatva/design';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EXPORT_LINE_COPY, lineDate, serverFileLine } from './export-hash-line';
import type * as Format from './format';

const downloads: { name: string; mime: string; data: BlobPart }[] = [];
vi.mock('./format', async (importOriginal) => {
  const real = await importOriginal<typeof Format>();
  return {
    ...real,
    download: (name: string, mime: string, data: BlobPart) => downloads.push({ name, mime, data }),
  };
});
const { ExportDialog } = await import('./ExportDialog');

/** PS-04 (`mvx_plan_export_hash`): the line under an export and the hash inside the file. */
const plan = applyPlanCommand(createBlankPlan('Our house'), {
  type: 'add_rect_room',
  x_mm: 0,
  y_mm: 0,
  w_mm: 8_000,
  h_mm: 6_000,
  name: 'Living',
  room_type: 'living',
});
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  const proto = window.HTMLDialogElement.prototype as unknown as Record<string, unknown>;
  proto.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  proto.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  downloads.length = 0;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
/** Hashing is truly asynchronous (crypto.subtle), so the line appears after the click's act. */
const waitFor = (check: () => void) => vi.waitFor(check, { timeout: 2_000 });
const render = (exportHash: boolean) =>
  act(() =>
    root.render(
      <ExportDialog
        open
        onClose={() => {}}
        plan={plan}
        status="user_edited"
        has3d={false}
        pro={{ ifc: true, xlsx: false, confirmed: true, exportHash }}
      />,
    ),
  );
const button = (t: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(t)) ?? null;
const line = () =>
  [...document.querySelectorAll('[role="status"]')].map((e) => e.textContent).join(' ');

describe('export match line (PS-04)', () => {
  it('switch on: IFC and DXF carry the hash and say they match the plan on screen', async () => {
    const hash = await sceneGeometryHash(plan);
    render(true);
    await act(async () => {
      button('IFC4 model')!.click();
      await Promise.resolve();
    });
    await waitFor(() => expect(line()).toContain(EXPORT_LINE_COPY.match(lineDate())));
    expect(downloads[0]!.data as string).toContain(`Tatva geometry_hash ${hash}`);
    await act(async () => {
      button('DXF')!.click();
      await Promise.resolve();
    });
    await waitFor(() => expect(downloads).toHaveLength(2));
    await waitFor(() => expect(line()).toContain('DXF downloaded'));
    expect(line()).toContain(EXPORT_LINE_COPY.match(lineDate()));
    expect(downloads.at(-1)!.data as string).toContain(`Tatva geometry_hash ${hash}`);
  });

  it('switch off: no hash in the files and no match line', async () => {
    render(false);
    await act(async () => {
      button('IFC4 model')!.click();
      await Promise.resolve();
    });
    await act(async () => {
      button('DXF')!.click();
      await Promise.resolve();
    });
    expect(downloads).toHaveLength(2);
    expect(line()).not.toContain('Matches the plan');
    for (const d of downloads) expect(d.data as string).not.toContain('geometry_hash');
  });

  it('a server file with the same hash matches; another hash says it is from an earlier version', async () => {
    const hash = await sceneGeometryHash(plan);
    expect(await serverFileLine(plan, hash, 4)).toBe(EXPORT_LINE_COPY.match(lineDate()));
    expect(await serverFileLine(plan, 'a'.repeat(64), 4)).toBe('Made from an earlier version 4.');
    expect(await serverFileLine(plan, null, 4)).toBeNull();
  });
});
