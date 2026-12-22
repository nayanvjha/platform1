import { describe, expect, it } from 'vitest';
import {
  AI_LABEL,
  SIZE_CONFIRMED,
  SIZE_SAMPLE,
  footerDate,
  footerWords,
  itemLines,
  pdfSizePoints,
  sizeBox,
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
    const lines = itemLines([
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
    expect(lines[0]).toBe(`Sofa by Atelier, solid wood, walnut, ${SIZE_SAMPLE}`);
    expect(lines[1]).toBe(`Chair, ${SIZE_CONFIRMED}`);
    expect(lines[2]).toBe('Lamp by Atelier, No longer available');
    expect(lines.join(' ')).not.toMatch(/₹|\$|price/i);
  });
});

describe('shapes and the image footer', () => {
  it('fits content into the shape without cropping it', () => {
    expect(sizeBox('4_3', 800, 600)).toEqual({ w: 800, h: 600 });
    expect(sizeBox('4_3', 800, 800)).toEqual({ w: 1067, h: 801 });
    const tall = sizeBox('9_16', 1000, 600);
    expect(tall.w).toBeGreaterThanOrEqual(1000);
    expect(tall.h).toBeGreaterThanOrEqual(600);
    expect(Math.abs(tall.w / tall.h - 9 / 16)).toBeLessThan(0.01);
    expect(pdfSizePoints('4_3')).toEqual([842, 632]);
    expect(pdfSizePoints('9_16')).toEqual([474, 842]);
  });
  it('the footer strip carries the words, escaped, at the chosen scale', () => {
    const svg = footerSvg(800, 2, {
      left: 'A & B, 19 Dec 2026',
      middle: '',
      right: 'Made on Tatva',
    });
    expect(svg).toContain('height="56"');
    expect(svg).toContain('A &amp; B, 19 Dec 2026');
    expect(svg).toContain('Made on Tatva');
  });
});
