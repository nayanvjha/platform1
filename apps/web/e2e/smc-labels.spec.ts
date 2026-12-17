import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/**
 * SMC-07 C on the stub: an idea, a design and a canvas picture whose own file says AI was used say so,
 * in words that name whose statement it is; a design whose file says nothing carries no label. The
 * canvas part needs CANVAS_E2E=on. Screenshots go to SMC07_SHOTS.
 */
const PUBLIC = 'http://localhost:3000';
const SHOTS = process.env.SMC07_SHOTS;
const WIDTHS = [390, 834, 1440] as const;
const FILE = '00000000-0000-4000-8000-0000000d0704';
const CANVAS = '00000000-0000-4000-8000-0000000d0710';

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}
/** A plain picture, so the label is seen beside something. */
const PICTURE = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="#b9a88c"/><rect y="520" width="1200" height="280" fill="#7d6c52"/></svg>`;

test.describe('what a picture file says about AI (SMC-07)', () => {
  test.skip(({ isMobile }) => isMobile, 'widths are set per test');
  test.beforeEach(({ page }) =>
    page.route(/said-photo\.jpg|\/images\//, (r) =>
      r.fulfill({ contentType: 'image/svg+xml', body: PICTURE }),
    ),
  );

  for (const width of WIDTHS) {
    test(`an idea and a design say it at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${PUBLIC}/ideas/00000000-0000-4000-8000-0000000d0701`);
      const label = page.getByTestId('declared-ai');
      await expect(label).toContainText('Made with AI by another tool');
      await expect(label).toContainText('Tatva AI did not make it.');
      await label.scrollIntoViewIfNeeded();
      await shot(page, `label-idea-${width}`);
      await page.goto(`${PUBLIC}/designs/00000000-0000-4000-8000-0000000c7102/x`);
      await expect(label).toBeVisible();
      await label.scrollIntoViewIfNeeded();
      await shot(page, `label-design-${width}`);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
      await page.goto(`${PUBLIC}/designs/00000000-0000-4000-8000-0000000c7103/x`);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(label).toHaveCount(0);
    });
  }

  test('a canvas marks the picture and its layer', async ({ page, context }) => {
    test.skip(process.env.CANVAS_E2E !== 'on', 'CANVAS_E2E=on only');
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
    const picture = (id: string, x: number, file_id: string) => ({
      id,
      type: 'image',
      parent_id: null,
      z: x,
      x,
      y: 60,
      w: 360,
      h: 240,
      rotation: 0,
      props: { file_id },
      locked: false,
      version: 1,
      file_id,
    });
    let asked: string | undefined;
    await page.route('**/api/v1/**', async (route) => {
      const u = new URL(route.request().url());
      // Live editing would put its own empty document over these two pictures.
      if (u.pathname.endsWith('/realtime/tickets'))
        return route.fulfill({ status: 503, body: '{}' });
      if (u.pathname.includes('/files/'))
        return route.fulfill({ contentType: 'image/svg+xml', body: PICTURE });
      if (u.pathname === `/api/v1/canvas/documents/${CANVAS}`) {
        asked = route.request().headers()['x-tatva-client-features'];
        return route.fulfill({
          json: {
            document: {
              id: CANVAS,
              project_id: null,
              title: 'Hall',
              kind: 'infinite',
              source_board_id: null,
              version: 1,
              role: 'owner',
              element_count: 2,
              updated_at: '2026-12-01T00:00:00.000Z',
            },
            elements: [
              picture('00000000-0000-4000-8000-0000000d0711', 60, FILE),
              picture(
                '00000000-0000-4000-8000-0000000d0712',
                480,
                '00000000-0000-4000-8000-0000000d0713',
              ),
            ],
            declared_ai: [{ file_id: FILE, value: 'other_tool' }],
          },
        });
      }
      await route.fulfill({
        response: await route.fetch({ url: `http://127.0.0.1:4100${u.pathname}${u.search}` }),
      });
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${PUBLIC}/canvas/${CANVAS}`);
    await expect(page.getByTestId('canvas-stage')).toHaveAttribute('data-ready', 'true');
    expect(asked).toBe('declared_ai');
    const layers = page.getByTestId('layers-list');
    await expect(layers.getByText(/Made with AI by another tool/)).toHaveCount(1);
    await expect(layers.getByRole('listitem')).toHaveCount(2);
    await page.waitForTimeout(1500);
    await expect(layers.getByText(/Made with AI by another tool/)).toHaveCount(1);
    await shot(page, 'label-canvas-1440');
  });
});
