import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderHook } from '@testing-library/react-native';
import { usePageMotion } from './page-motion';

let mockReduced = false;
jest.mock('./use-reduced-motion', () => ({ useReducedMotion: () => mockReduced }));

describe('usePageMotion (UX-03 AC-4)', () => {
  it('keeps each page its own way in', () => {
    mockReduced = false;
    const { result } = renderHook(() => usePageMotion());
    expect(result.current()).toBe('default');
    expect(result.current('slide_from_bottom')).toBe('slide_from_bottom');
  });

  it('shows every page at once under reduced motion', () => {
    mockReduced = true;
    const { result } = renderHook(() => usePageMotion());
    expect(result.current()).toBe('none');
    expect(result.current('slide_from_bottom')).toBe('none');
    expect(result.current('fade')).toBe('none');
  });

  it('is used by every page stack, and none sets a movement of its own', () => {
    const app = join(__dirname, '../app');
    const stacks = readdirSync(app, { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('_layout.tsx'))
      .map((f) => ({ f, s: readFileSync(join(app, f), 'utf8') }))
      .filter(({ s }) => /<Stack\b/.test(s));
    expect(stacks.length).toBeGreaterThan(8);
    for (const { f, s } of stacks) {
      expect({ f, ok: s.includes('animation: page()') }).toEqual({ f, ok: true });
      expect({ f, own: /animation: '(?!none')/.test(s) }).toEqual({ f, own: false });
    }
  });
});
