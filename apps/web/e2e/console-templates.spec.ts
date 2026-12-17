import { mkdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { signInStaff } from './session';

/**
 * SMC-02 (ADM-35): the staff pages for board templates against the stub (TEST FIXTURES only). No
 * sideways scroll at 768 and 1440 px. Screenshots go to SMC02_SHOTS.
 */
const ADMIN = 'http://admin.localhost:3000';
const SHOTS = process.env.SMC02_SHOTS;
const id = (n: number) => `00000000-0000-4000-8000-0000005c000${n}`;

test.describe('console board templates (SMC-02)', () => {
  test.skip(({ isMobile }) => isMobile, 'widths are set per test');

  for (const width of [768, 1440])
    test(`list and detail at ${width} px`, async ({ page, context }) => {
      await signInStaff(context, 'ops');
      await page.setViewportSize({ width, height: 900 });
      const shot = async (name: string) => {
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
        ).toBeLessThanOrEqual(0);
        if (!SHOTS) return;
        mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: `${SHOTS}/staff-${name}-${width}.png` });
      };
      await page.goto(`${ADMIN}/studio/templates`);
      await expect(page.getByRole('heading', { level: 1, name: 'Board templates' })).toBeVisible();
      await expect(page.getByRole('row', { name: /Galley kitchen/ })).toContainText(
        'Draft. 2 to fix',
      );
      await shot('list');

      await page.getByRole('button', { name: 'Copy a canvas' }).click();
      const dialog = page.getByRole('dialog', { name: 'Copy a canvas' });
      await dialog.getByLabel('Canvas address').fill('my living room');
      await expect(dialog).toContainText('That is not the address of a Tatva canvas.');
      await dialog.getByLabel('Canvas address').fill(`http://localhost:3000/canvas/${id(9)}`);
      await dialog.getByLabel('Name').fill('Quiet living room');
      // Only styles in use are offered.
      await expect(dialog.getByRole('checkbox', { name: 'Modern' })).toBeVisible();
      await expect(dialog.getByRole('checkbox', { name: 'Colonial' })).toHaveCount(0);
      await shot('copy');
      await page.keyboard.press('Escape');

      await page.getByRole('link', { name: 'Galley kitchen' }).click();
      await expect(page.getByRole('note')).toContainText('no places for a member to fill');
      await expect(page.getByRole('button', { name: 'Publish' })).toHaveCount(0);
      await expect(page.getByTestId('template-drawing')).toBeVisible();
      await shot('problems');
      await page.goto(`${ADMIN}/studio/templates/${id(2)}`);
      await expect(page.getByRole('button', { name: 'Publish' })).toBeVisible();
      await shot('draft');
    });

  test('Support reads and does not write', async ({ page, context }) => {
    await signInStaff(context, 'support');
    await page.goto(`${ADMIN}/studio/templates`);
    await expect(page.getByRole('link', { name: 'Calm living room' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy a canvas' })).toHaveCount(0);
    await page.goto(`${ADMIN}/studio/templates/${id(1)}`);
    await expect(page.getByTestId('template-drawing')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Take down' })).toHaveCount(0);
  });
});
