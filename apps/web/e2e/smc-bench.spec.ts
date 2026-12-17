import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { SmcMeasured } from '@tatva/contracts';
import { timing } from '@tatva/design';

/**
 * SMC-27: the web suites of the one benchmark harness (apps/api/test/ai/ahs-harness/smc). Runs only
 * with SMC_BENCH=on and CANVAS_E2E=on, against the stub API (TEST FIXTURES only), with live editing
 * refused so the save path is the one timed. Timings are written, never judged: no gate value is
 * recorded (D-SMC-09). Hard rules fail: an edit lost on reload, a serious axe violation.
 *
 * Run it with --workers=1: two pages timed together would slow each other.
 *
 * Out: `smc-editor.json` and `smc-axe.json` in SMC_BENCH_OUT, and a screenshot per screen and width.
 */
const OUT = process.env.SMC_BENCH_OUT;
const BASE = 'http://localhost:3000';
const STUB = 'http://127.0.0.1:4100';
const SIZES = [20, 100, 300];
const WIDTHS = [1440, 834, 390];
const KEYS = 30;
const PROJECT = '00000000-0000-4000-8000-00000000a010';
const AXE = createRequire(join(process.cwd(), 'package.json')).resolve('axe-core/axe.min.js');

test.skip(
  process.env.SMC_BENCH !== 'on' || process.env.CANVAS_E2E !== 'on',
  'SMC_BENCH=on and CANVAS_E2E=on only',
);
const write = (suite: string, results: SmcMeasured[]) => {
  process.stdout.write(`${JSON.stringify({ suite, results })}\n`);
  if (!OUT) return;
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, `${suite}.json`), `${JSON.stringify({ suite, results }, null, 2)}\n`);
};

test.beforeEach(async ({ context, page }) => {
  await page.route('**/api/v1/**', async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === '/api/v1/realtime/tickets')
      return route.fulfill({
        status: 503,
        json: {
          error: { code: 'SERVICE_UNAVAILABLE', message: 'off', details: {}, request_id: 'e2e' },
        },
      });
    const r = await route.fetch({ url: `${STUB}${u.pathname}${u.search}` });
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

/** A new canvas holding `n` elements: notes, words and shapes in turn. */
async function canvasOf(n: number): Promise<string> {
  const post = async (path: string, body: unknown) => {
    const r = await fetch(`${STUB}/api/v1/canvas/documents${path}`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    expect(r.ok).toBe(true);
    return (await r.json()) as { id: string };
  };
  const doc = await post('', { title: `${n} elements`, home_project_id: PROJECT });
  const ops = Array.from({ length: n }, (_, i) => ({
    op: 'create',
    element: {
      id: crypto.randomUUID(),
      type: (['sticky', 'text', 'shape'] as const)[i % 3],
      parent_id: null,
      z: i,
      x: (i % 10) * 110,
      y: Math.floor(i / 10) * 110,
      w: 100,
      h: 90,
      rotation: 0,
      props: [
        { text: `Note ${i}`, colour: 'sand' },
        { text: `Label ${i}`, size: 'm' },
        { shape: 'rectangle', fill: 'sage' },
      ][i % 3],
      locked: false,
      file_id: null,
    },
  }));
  await post(`/${doc.id}/ops`, { base_version: 1, ops });
  return doc.id;
}

async function open(page: Page, id: string, n: number) {
  await page.goto(`${BASE}/canvas/${id}`);
  const stage = page.getByTestId('canvas-stage');
  await expect(stage).toHaveAttribute('data-ready', 'true');
  const layers = page.locator('aside[aria-label="Layers"] li');
  await expect(layers).toHaveCount(n);
  // The top layer is the last one made. Selecting it here leaves the stage ready for the keyboard.
  await layers.first().getByRole('button').first().click();
  await stage.focus();
  return stage;
}

const x = async (id: string, n: number) => {
  const r = await fetch(`${STUB}/api/v1/canvas/documents/${id}`);
  const body = (await r.json()) as { elements: { z: number; x: number }[] };
  return body.elements.find((e) => e.z === n - 1)!.x;
};

test('editor: key to paint and save lag at 20, 100 and 300 elements, and nothing lost', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const results: SmcMeasured[] = [];
  let lost = 0;
  for (const n of SIZES) {
    const id = await canvasOf(n);
    await open(page, id, n);
    const start = await x(id, n);
    // From the key event's own time to the first frame after the one that drew it.
    await page.evaluate(() => {
      const w = window as unknown as { __paint: number[]; __last: number };
      w.__paint = [];
      window.addEventListener(
        'keydown',
        (e) => {
          w.__last = e.timeStamp;
          requestAnimationFrame(() =>
            requestAnimationFrame(() => w.__paint.push(performance.now() - e.timeStamp)),
          );
        },
        { capture: true },
      );
    });
    const saved = page.waitForRequest(
      (r) => r.method() === 'POST' && r.url().endsWith(`/${id}/ops`),
      { timeout: 30_000 },
    );
    for (let i = 0; i < KEYS; i += 1) {
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(
        (want) => (window as unknown as { __paint: number[] }).__paint.length >= want,
        i + 1,
      );
    }
    const paint = await page.evaluate(() => (window as unknown as { __paint: number[] }).__paint);
    await saved;
    await expect.poll(() => x(id, n), { timeout: 30_000 }).toBe(start + KEYS);

    // Lag: the last key of a burst to the save leaving the browser (the editor waits on purpose).
    const lags: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      const sent = page.waitForRequest(
        (r) => r.method() === 'POST' && r.url().endsWith(`/${id}/ops`),
      );
      await page.keyboard.press('ArrowRight');
      await sent;
      lags.push(
        await page.evaluate(
          () => performance.now() - (window as unknown as { __last: number }).__last,
        ),
      );
      await expect.poll(() => x(id, n)).toBe(start + KEYS + i + 1);
    }

    // An edit, then a reload before the save has left. The editor keeps it on this device and offers
    // it back; the edit is lost if the offer is missing or does not bring it to the server.
    await page.keyboard.press('ArrowRight');
    await page.reload();
    const want = start + KEYS + 6;
    const kept = await (async () => {
      await page
        .getByRole('button', { name: 'Restore unsaved changes' })
        .click({ timeout: 15_000 });
      await expect.poll(() => x(id, n), { timeout: 15_000 }).toBe(want);
      return true;
    })().catch(() => false);
    if (!kept) lost += 1;

    const data = { case: `${n} elements`, data_set: 'stub canvas, generated elements' };
    results.push(
      { metric: 'editor_input_to_paint_ms', state: 'measured', ...data, ...timing(paint) },
      { metric: 'editor_autosave_lag_ms', state: 'measured', ...data, ...timing(lags) },
    );
  }
  results.push({
    metric: 'editor_lost_ops',
    state: 'measured',
    case: 'reload before the save leaves',
    value: lost,
    samples: SIZES.length,
    data_set: 'stub canvas, generated elements',
  });
  write('smc-editor', results);
  expect(lost).toBe(0);
});

test('screens: serious axe violations and a picture at 1440, 834 and 390', async ({ page }) => {
  test.setTimeout(240_000);
  const id = await canvasOf(20);
  const screens = [
    ['canvas-list', '/canvas', 'Canvas'],
    ['canvas-editor', `/canvas/${id}`, '20 elements'],
  ] as const;
  const found: string[] = [];
  const results: SmcMeasured[] = [];
  for (const [name, path, heading] of screens)
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${BASE}${path}`);
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
      await page.waitForLoadState('networkidle');
      if (OUT) {
        mkdirSync(join(OUT, 'screens'), { recursive: true });
        await page.screenshot({ path: join(OUT, 'screens', `${name}-${width}.png`) });
      }
      await page.addScriptTag({ path: AXE });
      const bad = await page.evaluate(async () => {
        const w = window as unknown as {
          axe: {
            run: (
              c: Document,
              o: object,
            ) => Promise<{
              violations: { id: string; impact: string | null; nodes: { target: string[] }[] }[];
            }>;
          };
        };
        const r = await w.axe.run(document, {
          runOnly: {
            type: 'tag',
            values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'],
          },
          resultTypes: ['violations'],
        });
        return r.violations
          .filter((v) => v.impact === 'serious' || v.impact === 'critical')
          .flatMap((v) => v.nodes.map((t) => `${v.id} at ${t.target.join(' ')}`));
      });
      found.push(...bad.map((b) => `${name} ${width}: ${b}`));
      results.push({
        metric: 'axe_serious',
        state: 'measured',
        case: `${name} at ${width}`,
        value: bad.length,
        samples: 1,
        data_set: 'stub API fixtures',
      });
    }
  write('smc-axe', results);
  expect(found).toEqual([]);
});
