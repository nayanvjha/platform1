// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useWorkspaceProject } from './useWorkspaceProject';

// OX-7: a design that cannot be opened says so at the first failure, not after five quiet tries.

const read = vi.fn<() => Promise<unknown>>();
vi.mock('./workspace-client', async (actual) => ({
  ...(await actual<object>()),
  readProject: () => read(),
}));

let root: Root;
let host: HTMLElement;
const status = () => host.textContent;
/** Lets the promises a step started settle. */
const settle = (step: () => void) =>
  act(async () => {
    step();
    await vi.advanceTimersByTimeAsync(0);
  });
function Probe() {
  const ws = useWorkspaceProject('11111111-1111-4111-8111-111111111111');
  return <button onClick={ws.reload}>{ws.status}</button>;
}
beforeEach(() => {
  read.mockReset();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  host = document.createElement('div');
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('is failed after one lost answer, keeps trying, and Try again reads at once', async () => {
  read.mockResolvedValue({ ok: false, status: 0, code: 'NETWORK', aborted: false });
  await settle(() => root.render(<Probe />));
  expect(status()).toBe('failed');
  expect(read).toHaveBeenCalledTimes(1);
  await act(() => vi.advanceTimersByTimeAsync(2_000));
  expect(read).toHaveBeenCalledTimes(2);
  read.mockReturnValue(new Promise(() => undefined));
  await settle(() => {
    host.querySelector('button')!.click();
  });
  expect(status()).toBe('loading');
  expect(read).toHaveBeenCalledTimes(3);
});
