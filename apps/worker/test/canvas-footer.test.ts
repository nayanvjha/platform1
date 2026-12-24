import { describe, expect, it } from 'vitest';
import {
  AI_LABEL,
  SIZE_CONFIRMED,
  SIZE_SAMPLE,
  footerDate,
  footerWords,
  itemRows,
  pdfSizePoints,
  sizedPage,
  footerSvg,
} from '../src/exports/canvas-footer';

/** MB-09: the words of the export footer and of "What is on this moodboard". Never a price. */
describe('footer words', () => {
  it('writes the date as DD MMM YYYY in UTC', () => {
    expect(footerDate(new Date('2026-12-05T23:30:00Z'))).toBe('05 Dec 2026');
  });
  it('carries the title, the date and Made on Tatva; the Tatva AI label only with a Tatva AI item', () => {
    const date = new Date('2026-12-19T10:00:00Z');
    const plain = footerWords({ title: ' Living  room ', date, hasAi: false });
    expect(plain).toEqual({ left: 'Living room, 19 Dec 2026', middle: '', right: 'Made on Tatva' });
    expect(footerWords({ title: 'Living room', date, hasAi: true }).middle).toBe(AI_LABEL);
    expect(footerWords({ title: '', date, hasAi: false }).left).toBe('Moodboard, 19 Dec 2026');
  });
});

describe('item lines', () => {
  it('says the size honestly, flags a retired product and shows no price', () => {
    const rows = itemRows([
      {
        name: 'Sofa',
        maker: 'Atelier',
        materials: ['solid_wood'],
        colours: ['walnut'],
        retired: false,
        provenance: 'demo_template',
      },
      {
        name: 'Chair',
        maker: null,
        materials: [],
        colours: [],
        retired: false,
        provenance: 'manufacturer_confirmed',
      },
      {
        name: 'Lamp',
        maker: 'Atelier',
        materials: [],
        colours: [],
        retired: true,
        provenance: 'demo_template',
      },
    ]);
    expect(rows[0]).toEqual({
      name: 'Sofa by Atelier',
      detail: 'solid wood, walnut',
      chip: SIZE_SAMPLE,
    });
    expect(rows[1]).toEqual({ name: 'Chair', detail: '', chip: SIZE_CONFIRMED });
    expect(rows[2]?.chip).toBe('No longer available');
    expect(JSON.stringify(rows)).not.toMatch(/₹|\$|price/i);
  });
});

describe('shapes and the image footer', () => {
  it('makes a page of exactly the shape, footer included, and fits the content whole (AC-6)', () => {
    for (const [size, w, h] of [
      ['4_3', 2400, 1800],
      ['a4', 1697, 2400],
      ['9_16', 1350, 2400],
    ] as const)
      for (const [cw, ch] of [
        [800, 600],
        [5000, 300],
        [200, 4000],
      ] as const) {
        const p = sizedPage(size, cw, ch, { footer: true, scale: 1 });
        expect([p.w, p.h]).toEqual([w, h]);
        expect(p.band).toBeGreaterThanOrEqual(24);
        expect(p.left + cw * p.k).toBeLessThanOrEqual(p.w + 1);
        expect(p.top + ch * p.k).toBeLessThanOrEqual(p.h - p.band + 1);
      }
    expect(sizedPage('4_3', 800, 600, { footer: false, scale: 2 }).w).toBe(4800);
    expect(pdfSizePoints('4_3')).toEqual([842, 632]);
    expect(pdfSizePoints('9_16')).toEqual([474, 842]);
  });
  // MB-09 AC-3 (AI-Q10): ten exports holding a Tatva AI item, at the widths of every page shape.
  it('the label is whole in the footer of ten of ten exports with a Tatva AI item', () => {
    const titles = ['Living room', 'A & B', '', 'x'.repeat(60), 'घर का कमरा'];
    for (let i = 0; i < 10; i += 1) {
      const { w, h, band } = sizedPage((['4_3', 'a4', '9_16'] as const)[i % 3]!, 800, 600, {
        footer: true,
        scale: 1,
      });
      expect(band).toBeLessThan(h);
      const words = footerWords({
        title: titles[i % titles.length]!,
        date: new Date(Date.UTC(2026, 11, i + 1)),
        hasAi: true,
      });
      expect(footerSvg(w, band, words), `export ${i + 1}`).toContain(AI_LABEL);
    }
  });
  it('the footer strip carries the words, escaped, and cuts a long title before the label', () => {
    const svg = footerSvg(800, 56, {
      left: 'A & B, 19 Dec 2026',
      middle: '',
      right: 'Made on Tatva',
    });
    expect(svg).toContain('height="56"');
    expect(svg).toContain('A &amp; B, 19 Dec 2026');
    expect(svg).toContain('Made on Tatva');
    const long = footerSvg(600, 60, {
      left: `${'Living room for the whole family '.repeat(2)}, 19 Dec 2026`,
      middle: AI_LABEL,
      right: 'Made on Tatva',
    });
    expect(long).toContain(AI_LABEL);
    expect(long).toContain('...');
  });
});
