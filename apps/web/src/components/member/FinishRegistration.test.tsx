// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';

const readRegistration = vi.fn<() => Promise<{ kind: string }>>();
vi.mock('@/lib/pro-registration', () => ({
  PRO_REGISTER_PATH: '/professionals/register',
  readRegistration: () => readRegistration(),
}));
const { FinishRegistration } = await import('./FinishRegistration');
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it.each([
  ['not_started', true],
  ['ready', false],
  ['off', false],
  ['failed', false],
])('registration %s: the way on is to register: %s', async (kind, offered) => {
  readRegistration.mockResolvedValue({ kind });
  const host = document.createElement('div');
  const root = createRoot(host);
  await act(() =>
    Promise.resolve(
      root.render(
        <FinishRegistration>
          <p>Could not load this</p>
        </FinishRegistration>,
      ),
    ),
  );
  expect(host.querySelector('a[href="/professionals/register"]') !== null).toBe(offered);
  expect(host.textContent?.includes('Could not load this')).toBe(!offered);
  act(() => root.unmount());
});
