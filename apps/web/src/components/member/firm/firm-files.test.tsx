// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FirmFile, type FirmFileExport, type QuoteScope } from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FirmFiles } from './FirmFilesPage';

/** The screen, on documents the server wrote for a made-up firm. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const fixture = (name: string) =>
  FirmFile.parse(
    JSON.parse(
      readFileSync(join(process.cwd(), `../worker/test/fixtures/firm-files/${name}.json`), 'utf8'),
    ),
  );
const ok = <T,>(data: T) => Promise.resolve({ ok: true as const, status: 200, data });
const made = (over: Partial<FirmFileExport>): FirmFileExport => ({
  id: '00000000-0000-4000-8000-000000000001',
  version: 1,
  status: 'queued',
  page_count: null,
  byte_size: null,
  error_code: null,
  file_name: 'quote-v1.pdf',
  url: null,
  url_expires_at: null,
  ...over,
});
const incomplete = fixture('incomplete');
const final = fixture('client-2');
const api = {
  preview: vi.fn(() => ok(final)),
  make: vi.fn((..._: unknown[]) => ok(made({}))),
  file: vi.fn(() => ok(made({ status: 'failed', error_code: 'render' }))),
  saveScope: vi.fn((scope: QuoteScope) =>
    ok({
      ...incomplete,
      scope: scope.rows.map((r) => ({ ...r, name: 'Cabinets' })),
      content_hash: 'a'.repeat(64),
    }),
  ),
};
let host: HTMLDivElement;
let root: Root;
/** Does something and lets what it started settle. */
const after = (go: () => void) =>
  act(async () => {
    go();
    await Promise.resolve();
  });
const draw = (file: FirmFile, write = true) =>
  after(() => root.render(<FirmFiles api={api} first={file} write={write} />));
const button = (name: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent === name);
const at = (id: string) => host.querySelector(`[data-testid="${id}"]`);

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe('the files of a quote', () => {
  it('says a draft is incomplete and shows no price for a line without a rate', async () => {
    await draw(incomplete);
    expect(at('file-state')!.textContent).toContain('Rate needed on 2 lines.');
    const row = [...host.querySelectorAll('tbody tr')].filter((r) =>
      r.textContent.includes('Rate needed'),
    );
    expect(row).toHaveLength(2);
    for (const r of row) expect(r.textContent).not.toContain('0.00');
  });

  it('asks for the copy that was chosen, and says when a file could not be made', async () => {
    await draw(final);
    expect(at('file-state')).toBeNull();
    expect(at('file-changes')!.textContent).toContain('A loft above the wardrobe');
    await after(() => button('Download the PDF')!.click());
    expect(api.make).toHaveBeenLastCalledWith(2, 'client', 'pdf');
    await act(async () => vi.advanceTimersByTimeAsync(2_000));
    expect(host.querySelector('[role=alert]')!.textContent).toContain('could not be made');
    await after(() => host.querySelector<HTMLInputElement>('input[value=internal]')!.click());
    // What was said belonged to the other copy.
    expect(host.querySelector('[role=alert]')).toBeNull();
    expect(button('Download the PDF')).toBeUndefined();
    await after(() => button('Download the internal Excel file')!.click());
    expect(api.make).toHaveBeenLastCalledWith(2, 'internal', 'xlsx');
  });

  it('offers only the client copy to someone who does not set prices', async () => {
    await draw(incomplete, false);
    expect(host.querySelector('input[type=radio]')).toBeNull();
    expect(at('scope-form')).toBeNull();
    expect(button('Download the PDF')).toBeDefined();
  });

  it('says what is included and shows it in the preview once saved', async () => {
    await draw(incomplete);
    expect(at('file-scope')!.textContent).toContain('Not stated');
    await after(() => button('Choose')!.click());
    const label = [...host.querySelectorAll('label')].find((l) => l.textContent === 'Cabinets')!;
    const select = document.getElementById(label.htmlFor) as HTMLSelectElement;
    await after(() => {
      select.value = 'by_others';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await after(() => button('Save')!.click());
    expect(api.saveScope).toHaveBeenCalledWith({
      front_area: null,
      rows: [{ category: 'cabinets', state: 'by_others', note: null }],
    });
    expect(at('file-scope')!.textContent).toContain('CabinetsBy others');
  });
});
