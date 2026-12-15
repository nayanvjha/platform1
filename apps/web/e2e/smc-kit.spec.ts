import { createRequire } from 'node:module';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { signInStaff } from './session';

// SMC-17: axe-core on the Studio and community parts of the console kit page, in the default and
// Tatva AI workspace themes, at the desktop, tablet and phone widths of doc 19 section 2. Fails on
// serious or critical violations (contrast and target size included, which jsdom cannot measure).
const KIT = 'http://admin.localhost:3000/kit';
const AXE = createRequire(join(process.cwd(), 'package.json')).resolve('axe-core/axe.min.js');
const WIDTHS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'tablet', width: 834, height: 1112 },
  { name: 'phone', width: 390, height: 844 },
] as const;

interface AxeResult {
  violations: { id: string; impact: string | null; help: string; nodes: { target: string[] }[] }[];
}

async function serious(page: Page, label: string) {
  await page.addScriptTag({ path: AXE });
  const result = await page.evaluate(async () => {
    const w = window as unknown as {
      axe: { run: (ctx: Element, o: object) => Promise<AxeResult> };
    };
    return w.axe.run(document.querySelector('[data-testid="smc-kit"]') ?? document.body, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
      resultTypes: ['violations'],
    });
  });
  const bad = result.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map(
      (v) =>
        `${label}: ${v.id} (${v.help}) at ${v.nodes.map((n) => n.target.join(' ')).join('; ')}`,
    );
  expect(bad).toEqual([]);
}

test.describe('SMC-17 design layer accessibility', () => {
  test.beforeEach(async ({ context }) => signInStaff(context));

  for (const w of WIDTHS) {
    test(`both themes pass axe at ${w.width} wide (${w.name})`, async ({ page }) => {
      await page.setViewportSize({ width: w.width, height: w.height });
      await page.goto(KIT);
      const kit = page.getByTestId('smc-kit');
      await kit.scrollIntoViewIfNeeded();
      await expect(kit).toBeVisible();
      await expect(kit.getByRole('heading', { name: 'Default theme' })).toBeVisible();
      await expect(kit.getByRole('heading', { name: 'Tatva AI workspace theme' })).toBeVisible();
      // Nothing in the layer may push the page sideways at this width.
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
      await serious(page, w.name);
    });
  }

  test('a budget band reads as an Estimate, never a bare figure', async ({ page }) => {
    await page.goto(KIT);
    const kit = page.getByTestId('smc-kit');
    await expect(kit.getByText(/^Estimate /).first()).toBeVisible();
  });
});
