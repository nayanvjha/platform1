import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

/**
 * SMC-26 (S-17): the home journey card on a project page, in a real browser against the stub's
 * fixtures. Runs only with SPINE_E2E=on and JOURNEY_E2E=on; screenshots go to SMC26_SHOTS.
 */
const on = process.env.SPINE_E2E === 'on' && process.env.JOURNEY_E2E === 'on';
const SHOTS = process.env.SMC26_SHOTS;
const PID = '00000000-0000-4000-8000-00000000a010';
const AXE = createRequire(join(process.cwd(), 'package.json')).resolve('axe-core/axe.min.js');

test.skip(!on, 'SPINE_E2E=on and JOURNEY_E2E=on only');

test.beforeEach(async ({ context, page }) => {
  await page.route('**/api/v1/**', async (route) => {
    const u = new URL(route.request().url());
    const r = await route.fetch({ url: `http://127.0.0.1:4100${u.pathname}${u.search}` });
    await route.fulfill({ response: r });
  });
  await context.addCookies([
    {
      name: '__Host-tatva_member',
      value: 'e2e-spine',
      domain: 'localhost',
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
});

test('five steps, large enough to press, with no serious axe finding at four widths', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one run');
  await page.goto(`http://localhost:3000/projects/${PID}`);
  const card = page.getByTestId('journey');
  await expect(card.getByRole('listitem')).toHaveCount(5);
  await page.addScriptTag({ path: AXE });
  for (const width of [1440, 834, 390, 360]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(150);
    const serious = await page.evaluate(async () => {
      const w = window as unknown as {
        axe: {
          run: (c: string) => Promise<{ violations: { id: string; impact: string }[] }>;
        };
      };
      const r = await w.axe.run('[data-testid="journey"]');
      return r.violations
        .filter((x) => x.impact === 'serious' || x.impact === 'critical')
        .map((x) => x.id);
    });
    expect(serious, `axe at ${width}`).toEqual([]);
    const over = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(over, `no sideways scroll at ${width}`).toBeLessThanOrEqual(0);
    const tops = new Set<number>();
    for (const item of await card.getByRole('listitem').all())
      tops.add(Math.round((await item.boundingBox())!.y));
    // One rail from a tablet up; one under another on a phone.
    expect(tops.size, `rows at ${width}`).toBe(width >= 768 ? 1 : 5);
    for (const a of await card.getByRole('link').all())
      expect((await a.boundingBox())!.height, `target at ${width}`).toBeGreaterThanOrEqual(44);
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: `${SHOTS}/journey-${width}.png` });
    }
  }
});

test('a count filters the items below and takes you there', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'one run');
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto(`http://localhost:3000/projects/${PID}`);
  await page.getByTestId('journey').getByRole('link', { name: '1 board' }).click();
  const heading = page.getByRole('heading', { level: 2, name: 'Boards' });
  await expect(heading).toBeInViewport();
  await expect(page.getByTestId('asset-card')).toHaveCount(1);
});

test('a canvas offers "Convert to plan", at a size that can be pressed', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'one run');
  const CANVAS = '00000000-0000-4000-8000-00000000c0de';
  // The shared fixtures hold no canvas (the library test counts them), so one is added here.
  await page.route('**/api/v1/home-projects/*/assets?**', async (route) => {
    const u = new URL(route.request().url());
    const r = await route.fetch({ url: `http://127.0.0.1:4100${u.pathname}${u.search}` });
    const body = (await r.json()) as { data: Record<string, unknown>[] };
    body.data.unshift({
      ...body.data[0],
      id: '00000000-0000-4000-8000-00000000c0da',
      kind: 'canvas_document',
      ref_id: CANVAS,
      file_id: null,
      title: 'Living room canvas',
    });
    await route.fulfill({ response: r, json: body });
  });
  await page.goto(`http://localhost:3000/projects/${PID}`);
  const link = page.getByRole('link', { name: 'Convert to plan: Living room canvas' });
  await expect(link).toHaveAttribute('href', `/canvas/${CANVAS}?do=plan`);
  for (const width of [1440, 834, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await link.scrollIntoViewIfNeeded();
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/to-plan-${width}.png` });
  }
});
