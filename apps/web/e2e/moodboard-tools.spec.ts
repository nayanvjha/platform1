import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { expectNoSeriousAxe } from './ai-workspace-helpers';

/**
 * MB-05, 06, 07 and 09 on the web moodboard, against the stub (TEST FIXTURES only), with
 * CANVAS_E2E=on and MOODBOARD_E2E=on: Colours, Products, Notes and Share open, say what they should,
 * pass axe and never scroll sideways at 1440, 834 and 390 px. Pictures go to MOODBOARD_SHOTS.
 */
const on = process.env.CANVAS_E2E === 'on' && process.env.MOODBOARD_E2E === 'on';
const SHOTS = process.env.MOODBOARD_SHOTS;
const BASE = 'http://localhost:3000';
test.skip(!on, 'CANVAS_E2E=on and MOODBOARD_E2E=on only');

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const product = (n: number, o: object = {}) => ({
  element_id: id(40 + n),
  product_id: id(50 + n),
  variant_id: null,
  name: 'TEST Teak sofa',
  maker: 'TEST Maker',
  status: 'active',
  size_provenance: 'demo_template',
  size_label: 'Sample size, not confirmed by the maker',
  size_line: '2,100 x 900 x 800 mm',
  variants: [],
  materials: ['Teak'],
  colours: ['Walnut'],
  room: null,
  ...o,
});
const note = (kind: 'note' | 'comment', name: string, text: string) => ({
  kind,
  element_id: null,
  thread_id: null,
  name,
  text,
  line: `${name}: ${text}`,
});

test.beforeEach(async ({ context, page }, info) => {
  test.skip(info.project.name !== 'desktop', 'one run');
  await page.route('**/api/v1/**', async (route) => {
    const u = new URL(route.request().url());
    const p = u.pathname;
    if (p.endsWith('/realtime/tickets')) return route.fulfill({ status: 503, json: {} });
    if (/\/canvas\/documents\/[^/]+\/products$/.test(p))
      return route.fulfill({
        json: {
          items: [
            product(1),
            product(2, { name: 'TEST Cane chair', status: 'retired', size_label: null }),
          ],
          price_note: 'Price not shown on Tatva yet',
        },
      });
    if (p.endsWith('/canvas/palettes'))
      return route.fulfill({
        json: {
          palettes: [
            {
              id: 'test-calm',
              name: 'TEST Calm',
              kind: 'tatva',
              colours: [
                { hex: '#c8b89a', family: 'sand' },
                { hex: '#55604a', family: 'olive' },
                { hex: '#8a5a3c', family: 'walnut' },
              ],
            },
          ],
        },
      });
    if (p.endsWith('/notes-summary'))
      return route.fulfill({
        json: {
          lines: [
            note('note', 'TEST Teak sofa', 'Prefer darker fabric'),
            note('comment', 'Moodboard', 'Keep the window clear'),
          ],
        },
      });
    const r = await route.fetch({ url: `http://127.0.0.1:4100${p}${u.search}` });
    await route.fulfill({ response: r });
  });
  await context.addCookies([
    {
      name: '__Host-tatva_member',
      value: 'e2e-canvas',
      domain: 'localhost',
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
  await page.goto(`${BASE}/canvas`);
  await page.getByRole('button', { name: /^New (canvas|moodboard)$/ }).click();
  await page.waitForURL(/\/canvas\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId('canvas-stage')).toHaveAttribute('data-ready', 'true');
});

/** Each width: a picture, no sideways scroll, and the dialog inside the window. */
const look = async (page: Page, name: string, box: string) => {
  for (const width of [1440, 834, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(300);
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: `${SHOTS}/${name}-${width}.png` });
    }
    const at = await page.getByTestId(box).boundingBox();
    expect(at, `${name} at ${width}`).not.toBeNull();
    expect(at!.x, `${name} left at ${width}`).toBeGreaterThanOrEqual(0);
    expect(at!.x + at!.width, `${name} right at ${width}`).toBeLessThanOrEqual(width + 1);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await expectNoSeriousAxe(page);
};

test('Products: names, sizes in words, and never a price', async ({ page }) => {
  await page.getByTestId('canvas-list').click();
  const box = page.getByTestId('moodboard-list-dialog');
  await expect(box).toContainText('TEST Teak sofa');
  await expect(box).toContainText('Sample size, not confirmed by the maker');
  await expect(box).toContainText('Price not shown on Tatva yet');
  await expect(box).not.toContainText('₹');
  await look(page, 'MB-06-products', 'moodboard-list-dialog');
});

test('Notes: one line each, to read or copy', async ({ page }) => {
  await page.getByTestId('canvas-notes').click();
  const box = page.getByTestId('moodboard-notes-dialog');
  await expect(box).toContainText('Prefer darker fabric');
  await expect(box).toContainText('Keep the window clear');
  await look(page, 'MB-07-notes', 'moodboard-notes-dialog');
});

test('Colours opens', async ({ page }) => {
  await page.getByTestId('canvas-colours').click();
  await expect(page.getByTestId('palette-dialog')).toBeVisible();
  await look(page, 'MB-05-colours', 'palette-dialog');
});

test('Share opens with its choices, and Escape closes it', async ({ page }) => {
  await page.getByTestId('canvas-share').click();
  await expect(page.getByTestId('share-options')).toBeVisible();
  await look(page, 'MB-09-share', 'share-dialog');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('share-dialog')).toHaveCount(0);
});
