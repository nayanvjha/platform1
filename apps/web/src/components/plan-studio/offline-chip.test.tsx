// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { OfflineChip } from './OfflineChip';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => vi.restoreAllMocks());

it('says the connection is gone, and goes away when it is back', () => {
  let online = true;
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
  const host = document.createElement('div');
  const root = createRoot(host);
  act(() => root.render(<OfflineChip />));
  expect(host.textContent).toBe('');
  online = false;
  act(() => void window.dispatchEvent(new Event('offline')));
  expect(host.querySelector('[role="status"]')?.textContent).toContain('You are offline.');
  online = true;
  act(() => void window.dispatchEvent(new Event('online')));
  expect(host.textContent).toBe('');
  act(() => root.unmount());
});
