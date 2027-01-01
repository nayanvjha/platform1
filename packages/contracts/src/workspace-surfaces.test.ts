import { describe, expect, it } from 'vitest';
import { SURFACE_COPY, designMoodboard, moodboardColours, projectColours } from './index';

/** Paint makers sold in India, and the shapes their shade codes take ("8456", "L124", "0912-P"). */
const BRANDS =
  /asian paints|berger|nerolac|dulux|nippon|indigo paints|shalimar|jotun|birla opus|royale|apcolite/i;
const SHADE_CODE = /\b[A-Z]{0,2}\d{3,5}(-?[A-Z])?\b/;

const words = (v: unknown): string[] =>
  typeof v === 'string'
    ? [v]
    : v && typeof v === 'object'
      ? Object.values(v).flatMap(words)
      : typeof v === 'function'
        ? []
        : [];

describe('surfaces and light (AI-06 AC-6)', () => {
  it('never names a paint brand or a shade code', () => {
    const all = words(SURFACE_COPY);
    expect(all.length).toBeGreaterThan(40);
    for (const w of all) {
      expect(w).not.toMatch(BRANDS);
      expect(w).not.toMatch(SHADE_CODE);
    }
  });
});

describe("a moodboard's colours for a surface (AI-06 FR-2)", () => {
  it('are its own swatches, each once, in order, with hidden and other items left out', () => {
    const el = (type: string, props: Record<string, unknown>, hidden?: boolean) => ({
      type,
      props,
      ...(hidden ? { hidden } : {}),
    });
    expect(
      moodboardColours([
        el('swatch', { hex: '#AA5533' }),
        el('image', { hex: '#111111' }),
        el('swatch', { hex: '#aa5533' }),
        el('swatch', { hex: '#222222' }, true),
        el('swatch', { hex: 'teal' }),
        el('swatch', { hex: '#ddeeff' }),
      ]),
    ).toEqual(['#aa5533', '#ddeeff']);
  });
  it('opens on the moodboard the design takes pictures from', () => {
    expect(designMoodboard({ references: [{}, { source: { document_id: 'b' } }] })).toBe('b');
    expect(designMoodboard({ references: [{ source: {} }] })).toBeNull();
  });
});

describe('the project colours beside a surface', () => {
  const run = (...palette: string[]) => ({ concepts: [{ palette }] });
  it('shows one swatch for shades that look the same, and keeps the ones that do not', () => {
    const p = {
      runs: [run('#34353A', '#e8e1d3'), run('#35363b', '#8a6a3f')],
      references: [{ analysis: { palette: ['#34353a', '#5b6b52'] } }, { analysis: null }],
    };
    expect(projectColours(p)).toEqual(['#34353a', '#e8e1d3', '#8a6a3f', '#5b6b52']);
  });
});
