// @vitest-environment jsdom
import {
  applyPlanCommand,
  createBlankPlan,
  geometryHashLine,
  sceneGeometryHash,
} from '@tatva/design';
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

/** A 1 by 1 PNG (test fixture): jsdom draws nothing, so the canvas hands this back. */
const PNG_BYTES = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
);

/** jsdom's Blob has no `arrayBuffer`; browsers do. */
const readBlob = (b: Blob) =>
  new Promise<ArrayBuffer>((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as ArrayBuffer);
    r.readAsArrayBuffer(b);
  });
if (!('arrayBuffer' in Blob.prototype))
  Object.assign(Blob.prototype, {
    arrayBuffer(this: Blob) {
      return readBlob(this);
    },
  });
const bytesOf = async (d: BlobPart) =>
  d instanceof Uint8Array ? d : new Uint8Array(await readBlob(d as Blob));

describe('export match line (PS-04)', () => {
  it('SVG and PNG carry the hash only while the switch is on', async () => {
    vi.stubGlobal(
      'Image',
      class {
        naturalWidth = 10;
        naturalHeight = 10;
        src = '';
        decode = () => Promise.resolve();
      },
    );
    URL.createObjectURL = () => 'blob:test';
    URL.revokeObjectURL = () => {};
    const ctx = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue({ drawImage: () => {} } as unknown as CanvasRenderingContext2D);
    const toBlob = vi
      .spyOn(HTMLCanvasElement.prototype, 'toBlob')
      .mockImplementation((done) => done(new Blob([PNG_BYTES])));
    const line = geometryHashLine(await sceneGeometryHash(plan));
    for (const on of [false, true]) {
      downloads.length = 0;
      render(on);
      await act(async () => {
        button('SVG drawing')!.click();
        await Promise.resolve();
      });
      await waitFor(() => expect(downloads).toHaveLength(1));
      await act(async () => {
        button('PNG image')!.click();
        await Promise.resolve();
      });
      await waitFor(() => expect(downloads).toHaveLength(2));
      const svg = downloads[0]!.data as string;
      const png = new TextDecoder().decode(await bytesOf(downloads[1]!.data));
      if (on) {
        expect(svg).toContain(`<!-- ${line} -->`);
        expect(png).toContain(`tEXtComment\0${line}`);
      } else {
        expect(svg + png).not.toContain('geometry_hash');
        expect(await bytesOf(downloads[1]!.data)).toEqual(PNG_BYTES);
      }
    }
    ctx.mockRestore();
    toBlob.mockRestore();
    vi.unstubAllGlobals();
  });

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
