// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditedReport } from './EditedReport';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const version = { run_id: 'run-1', file_id: 'file-2' };
const answer = (outputs: { id: string; file_id: string }[]) =>
  vi.fn(() => Promise.resolve({ ok: true, data: { outputs } })) as never;

describe('PT-10 FR-1: Report on an edited look', () => {
  it('finds the picture in the run that made the edit, then offers Report', async () => {
    const read = answer([
      { id: 'out-1', file_id: 'file-1' },
      { id: 'out-2', file_id: 'file-2' },
    ]);
    await act(async () => {
      root.render(<EditedReport version={version} read={read} />);
      await Promise.resolve();
    });
    expect(read).toHaveBeenCalledWith('run-1');
    expect(host.querySelector('button')?.textContent).toMatch(/Report/);
  });

  it('offers nothing when the run holds another picture', async () => {
    const read = answer([{ id: 'out-1', file_id: 'file-1' }]);
    await act(async () => {
      root.render(<EditedReport version={version} read={read} />);
      await Promise.resolve();
    });
    expect(read).toHaveBeenCalled();
    expect(host.querySelector('button')).toBeNull();
  });
});
