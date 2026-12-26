import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { darkThemeOn, htmlTheme } from './web-theme';

const read = vi.fn<(path: string) => Promise<unknown>>();
vi.mock('./public-api', () => ({ publicRead: (path: string) => read(path) }));

/** QA-09 AC-3: `dark_theme` off pins the page to light, and on again lets it follow the reader. */
const answer = (state: 'on' | 'off') =>
  read.mockResolvedValue({
    kind: 'ok',
    data: { flags: { dark_theme: { state, missing: [] } } },
  });

beforeEach(() => vi.stubEnv('API_INTERNAL_URL', 'http://api.localhost:4000'));
afterEach(() => vi.unstubAllEnvs());

describe('dark_theme switch', () => {
  it('on, off, on: <html> is pinned to light only while the switch is off', async () => {
    for (const [state, theme] of [
      ['on', undefined],
      ['off', 'light'],
      ['on', undefined],
    ] as const) {
      answer(state);
      expect(htmlTheme(await darkThemeOn())).toBe(theme);
    }
  });
});
