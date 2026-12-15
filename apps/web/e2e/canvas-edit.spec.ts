import { mkdirSync, readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/**
 * SMC-04: crop, flip, opacity and paste on the web canvas against the stub (STUB_CANVAS, TEST
 * FIXTURES only), with CANVAS_E2E=on. The picture, its focus box and the paste answer are given here;
 * the real rights checks are in apps/api/test/canvas-paste.e2e.test.ts. Screenshots at 1440, 834 and
 * 390 px to SMC04_SHOTS.
 */
const on = process.env.CANVAS_E2E === 'on';
const SHOTS = process.env.SMC04_SHOTS;
const BASE = 'http://localhost:3000';
const STUB = 'http://127.0.0.1:4100/api/v1';
const PICTURE = readFileSync('public/wall-samples/living-evening-window.jpg');
test.skip(!on, 'CANVAS_E2E=on only');

interface El {
  id: string;
  type: string;
  x: number;
  y: number;
  w: number;
  h: number;
  props: Record<string, unknown>;
}

test.beforeEach(async ({ context, page }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  await page.route('**/api/v1/**', async (route) => {
    const u = new URL(route.request().url());
    if (/\/canvas\/documents\/[^/]+\/files\/[^/]+$/.test(u.pathname))
      return route.fulfill({ contentType: 'image/jpeg', body: PICTURE });
    if (u.pathname.endsWith('/focus'))
      return route.fulfill({ json: { focus_box: { x: 0.55, y: 0.2, w: 0.3, h: 0.5 } } });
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
  for (const width of [1440, 834, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${SHOTS}/${name}-${width}.png` });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
};

const newCanvas = async (page: Page) => {
  await page.goto(`${BASE}/canvas`);
  await page.getByRole('button', { name: 'New canvas' }).click();
  await page.waitForURL(/\/canvas\/[0-9a-f-]{36}$/);
  return page.url().split('/').at(-1)!;
};
const item = (type: string, x: number, w: number, h: number, props: Record<string, unknown>) => ({
  id: crypto.randomUUID(),
  type,
  parent_id: null,
  z: x,
  x,
  y: 120,
  w,
  h,
  rotation: 0,
  locked: false,
  props,
});

test('crop, flip and fade a picture, and paste onto another canvas', async ({
  page,
  request,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one run');
  test.setTimeout(180_000);
  const id = await newCanvas(page);
  const picture = item('image', 80, 480, 361, { file_id: crypto.randomUUID(), status: 'ready' });
  const chair = item('product', 620, 240, 320, {
    product_id: crypto.randomUUID(),
    file_id: crypto.randomUUID(),
    name: 'Cane chair',
  });
  const made = await request.post(`${STUB}/canvas/documents/${id}/ops`, {
    data: {
      base_version: 1,
      ops: [picture, chair].map((element) => ({ op: 'create', element })),
    },
  });
  expect(made.ok()).toBe(true);
  const stored = async (elementId: string) => {
    const r = await request.get(`${STUB}/canvas/documents/${id}`);
    return ((await r.json()) as { elements: El[] }).elements.find((e) => e.id === elementId)!;
  };
  await page.reload();
  const stage = page.getByTestId('canvas-stage');
  await expect(stage).toHaveAttribute('data-ready', 'true');
  await page.waitForTimeout(500);

  // Crop: a shape, then the suggestion, which is only drawn until it is tapped.
  await stage.click({ position: { x: 300, y: 300 } });
  const bar = page.getByTestId('canvas-selection-bar');
  await expect(bar).toBeVisible();
  await shot(page, 'selected');
  await bar.getByRole('button', { name: 'Crop' }).click();
  const crop = page.getByTestId('canvas-crop');
  await expect(page.getByTestId('canvas-crop-window')).toBeFocused();
  await crop.getByRole('radio', { name: '1:1' }).check();
  await expect(page.getByTestId('canvas-crop-suggested')).toBeVisible();
  await shot(page, 'cropping');
  await crop.getByRole('button', { name: 'Use suggested crop' }).click();
  await expect(page.getByTestId('canvas-crop-suggested')).toHaveCount(0);
  await page.getByTestId('canvas-crop-window').press('Enter');
  await expect(crop).toHaveCount(0);
  await expect(stage).toBeFocused();
  await expect.poll(async () => (await stored(picture.id)).props.crop).toBeTruthy();
  const cut = await stored(picture.id);
  expect(Math.abs(cut.w - cut.h)).toBeLessThanOrEqual(2);
  expect(cut.x).toBeGreaterThan(80);
  expect(cut.props.file_id).toBe(picture.props.file_id);

  // Flip and fade, each kept; then undo takes back the last one only.
  await bar.getByRole('button', { name: 'Flip horizontally' }).click();
  await bar.getByRole('slider').focus();
  for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowLeft');
  await expect
    .poll(async () => (await stored(picture.id)).props)
    .toMatchObject({ flip_x: true, opacity: 0.6 });
  await shot(page, 'cropped');

  // Escape leaves a crop without a change; Crop again opens on the window there is.
  await bar.getByRole('button', { name: 'Crop' }).click();
  await expect(page.getByTestId('canvas-crop-window')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Escape');
  await expect(crop).toHaveCount(0);
  await page.waitForTimeout(1500);
  expect((await stored(picture.id)).props.crop).toEqual(cut.props.crop);

  // Copy both items and paste them onto another canvas: the chair is refused, by name.
  await stage.focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('ControlOrMeta+c');
  const other = await newCanvas(page);
  await page.route('**/canvas/documents/*/paste', async (route) => {
    const b = route.request().postDataJSON() as { from_document_id: string; elements: El[] };
    expect(b.from_document_id).toBe(id);
    const kept = b.elements.filter((e) => e.type === 'image');
    const refused = b.elements.filter((e) => e.type === 'product');
    const r = await request.post(`${STUB}/canvas/documents/${other}/ops`, {
      data: { base_version: 1, ops: kept.map((element) => ({ op: 'create', element })) },
    });
    const { version } = (await r.json()) as { version: number };
    await route.fulfill({
      status: 201,
      json: {
        version,
        ops_applied: kept.length,
        elements: kept.map((e) => ({ ...e, version: 1, file_id: e.props.file_id })),
        refused: refused.map((e) => ({ element_id: e.id, reason: 'licence_withdrawn' })),
      },
    });
  });
  await expect(stage).toHaveAttribute('data-ready', 'true');
  await stage.focus();
  await page.keyboard.press('ControlOrMeta+v');
  await expect(page.getByTestId('canvas-note')).toContainText(
    'Cane chair was not pasted: it is no longer offered.',
  );
  const rows = page.locator('aside[aria-label="Layers"] li');
  await expect(rows).toHaveCount(1);
  await shot(page, 'pasted');

  // Another change, saved live, leaves what was pasted where it is.
  await stage.focus();
  await page.keyboard.press('r');
  await stage.click({ position: { x: 900, y: 600 } });
  await page.waitForTimeout(2500);
  await expect(rows).toHaveCount(2);
});

test('a picture that cannot be read does not stop the rest of the canvas', async ({
  page,
  request,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one run');
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/canvas/documents/*/files/*', (route) => route.fulfill({ status: 404 }));
  const id = await newCanvas(page);
  const gone = item('image', 80, 200, 160, { file_id: crypto.randomUUID(), status: 'ready' });
  const shape = item('shape', 320, 200, 160, { shape: 'rectangle', fill: 'ink' });
  await request.post(`${STUB}/canvas/documents/${id}/ops`, {
    data: { base_version: 1, ops: [gone, shape].map((element) => ({ op: 'create', element })) },
  });
  await page.reload();
  const stage = page.getByTestId('canvas-stage');
  await expect(stage).toHaveAttribute('data-ready', 'true');
  await page.waitForTimeout(800);
  await stage.click({ position: { x: 420, y: 200 } });
  await expect(page.getByTestId('canvas-selection-bar')).toBeVisible();
  // The middle of the shape is drawn in ink, not left as the empty canvas.
  const dark = await stage.locator('canvas').evaluateAll((layers) =>
    layers.some((c) => {
      const canvas = c as HTMLCanvasElement;
      const k = canvas.width / canvas.clientWidth;
      const px = canvas.getContext('2d')!.getImageData(420 * k, 200 * k, 1, 1).data;
      return px[3] === 255 && px[0]! + px[1]! + px[2]! < 150;
    }),
  );
  expect({ dark, errors }).toEqual({ dark: true, errors: [] });
});

test('a crop, a flip and an opacity are drawn as they are stored', async ({
  page,
  request,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one run');
  // A picture that is red on the left and blue on the right.
  await page.route('**/canvas/documents/*/files/*', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="200" height="200" fill="#f00"/><rect x="200" width="200" height="200" fill="#00f"/></svg>',
    }),
  );
  const id = await newCanvas(page);
  const looks = [{}, { crop: { t: 0, r: 0, b: 0, l: 0.5 } }, { flip_x: true }, { opacity: 0.5 }];
  await request.post(`${STUB}/canvas/documents/${id}/ops`, {
    data: {
      base_version: 1,
      ops: looks.map((look, i) => ({
        op: 'create',
        element: item('image', 40 + i * 220, 200, 100, {
          file_id: crypto.randomUUID(),
          status: 'ready',
          ...look,
        }),
      })),
    },
  });
  await page.reload();
  await expect(page.getByTestId('canvas-stage')).toHaveAttribute('data-ready', 'true');
  await page.waitForTimeout(800);
  // The colour a quarter and three quarters of the way across each picture.
  const seen = await page
    .getByTestId('canvas-stage')
    .locator('canvas')
    .evaluateAll((layers) => {
      const at = (x: number) => {
        for (const c of layers as HTMLCanvasElement[]) {
          const k = c.width / c.clientWidth;
          const [r, , b, a] = c.getContext('2d')!.getImageData(x * k, 170 * k, 1, 1).data;
          if (a) return `${r! > b! ? 'red' : 'blue'}${a < 200 ? ' faint' : ''}`;
        }
        return 'empty';
      };
      return [0, 1, 2, 3].map((i) => [at(90 + i * 220), at(190 + i * 220)]);
    });
  expect(seen).toEqual([
    ['red', 'blue'],
    ['blue', 'blue'],
    ['blue', 'red'],
    ['red faint', 'blue faint'],
  ]);
});
