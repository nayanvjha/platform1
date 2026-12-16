import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/**
 * SMC-09: Check this board on the web canvas against the stub (STUB_CANVAS, TEST FIXTURES only), with
 * CANVAS_E2E=on. Opening the panel checks the board; a finding chosen from the keyboard selects its
 * two items; the room adds the essentials; and the canvas is the same after as before. Screenshots at
 * 1440, 1024 and 834 px to SMC09_SHOTS (the web canvas is not offered below 768 px).
 */
const on = process.env.CANVAS_E2E === 'on';
const SHOTS = process.env.SMC09_SHOTS;
const BASE = 'http://localhost:3000';
const STUB = 'http://127.0.0.1:4100/api/v1';
test.skip(!on, 'CANVAS_E2E=on only');

test.beforeEach(async ({ context, page }) => {
  await page.route('**/api/v1/**', async (route) => {
    const u = new URL(route.request().url());
    const r = await route.fetch({ url: `http://127.0.0.1:4100${u.pathname}${u.search}` });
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
});

const shot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  for (const width of [1440, 1024, 834]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${SHOTS}/${name}-${width}.png` });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
};

test('check a board, select a finding, and change nothing', async ({ page, request }, info) => {
  test.skip(info.project.name !== 'desktop', 'one run');
  test.setTimeout(120_000);
  await page.goto(`${BASE}/canvas`);
  await page.getByRole('button', { name: 'New canvas' }).click();
  await page.waitForURL(/\/canvas\/[0-9a-f-]{36}$/);
  const id = page.url().split('/').at(-1)!;
  // Two copies of one picture, and a product card the stub's catalogue does not have.
  const file = crypto.randomUUID();
  const element = (type: string, x: number, props: object) => ({
    op: 'create',
    element: {
      id: crypto.randomUUID(),
      type,
      parent_id: null,
      z: x,
      x,
      y: 80,
      w: 200,
      h: 160,
      rotation: 0,
      locked: false,
      props,
    },
  });
  const made = await request.post(`${STUB}/canvas/documents/${id}/ops`, {
    data: {
      base_version: 1,
      ops: [
        element('image', 60, { file_id: file, status: 'ready' }),
        element('image', 320, { file_id: file, status: 'ready' }),
        element('product', 580, { product_id: crypto.randomUUID(), name: 'Teak dining table' }),
      ],
    },
  });
  expect(made.ok()).toBe(true);
  const read = async (): Promise<unknown> => {
    const r = await request.get(`${STUB}/canvas/documents/${id}`);
    return (await r.json()) as unknown;
  };
  const before = await read();

  await page.reload();
  await expect(page.getByTestId('canvas-stage')).toHaveAttribute('data-ready', 'true');
  await page.getByTestId('canvas-check').click();
  const panel = page.getByTestId('check-panel');
  await expect(panel.getByRole('heading', { level: 3 })).toHaveText([
    'Repeated pictures',
    'Products to replace',
  ]);
  await expect(panel).not.toContainText(/score|overlap|alignment/i);

  await panel.getByTestId('check-room').selectOption('living');
  await expect(panel).toContainText('No rug yet');
  await expect(panel).toContainText("Lighting can't be checked yet");
  await shot(page, 'findings');

  await panel.getByRole('button', { name: 'The same picture appears twice' }).press('Enter');
  await expect(page.getByText('2 items selected')).toBeAttached();
  await expect(page.getByRole('application')).toBeFocused();
  // Longer than the editor's one second save, so a change would have been sent.
  await page.waitForTimeout(1500);
  expect(await read()).toEqual(before);

  // On a tablet the panel stays reachable, over the canvas.
  await page.setViewportSize({ width: 834, height: 1112 });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Find a replacement' })).toBeHidden();
  await page.setViewportSize({ width: 1440, height: 900 });
  await panel.getByRole('button', { name: 'Find a replacement' }).click();
  await expect(
    page.getByTestId('import-panel').getByRole('tab', { name: 'Catalogue' }),
  ).toHaveAttribute('aria-selected', 'true');
});
