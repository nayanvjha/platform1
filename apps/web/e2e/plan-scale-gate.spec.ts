import { expect, test } from '@playwright/test';
import { applyPlanCommand, createBlankPlan } from '@tatva/design';
import { at, openAccountPlan } from './plan-gates-helpers';

// PS-02 (FR-3, FR-5, AC-2): a plan traced over a picture that was never scaled shows no size
// anywhere on the screen; one length the person knows sets the scale, and the sizes appear.
test.skip(process.env.PLAN_GATES_E2E !== 'on', 'plan gates run only (PLAN_GATES_E2E=on)');

/** A length or area: "3,000 mm", "12 sq ft", "3.0 m". Heights and typed settings are not rooms. */
const SIZE = /\d[\d,.]*\s*(?:mm|m²|sq ft|sq m)(?![A-Za-z])/;

function traced() {
  let plan = applyPlanCommand(createBlankPlan('Traced'), {
    type: 'set_underlay',
    underlay: {
      file_name: 'plan.png',
      width_px: 1_000,
      height_px: 800,
      mm_per_px: 10,
      calibrated: false,
      opacity: 0.5,
    },
  });
  const corners = [
    { x: 0, y: 0 },
    { x: 4_000, y: 0 },
    { x: 4_000, y: 3_000 },
    { x: 0, y: 3_000 },
  ];
  for (const [i, a] of corners.entries())
    plan = applyPlanCommand(plan, {
      type: 'add_wall',
      a,
      b: corners[(i + 1) % 4]!,
      source: 'user',
    });
  return plan;
}

test('no size is shown until one known length sets the scale', async ({ page }) => {
  await openAccountPlan(page, traced());
  const canvas = page.locator('svg[role="application"]');
  await expect(canvas).not.toContainText(SIZE);
  await page.getByRole('tab', { name: 'Quantities' }).click();
  await expect(page.getByText(/Not scaled yet/).first()).toBeVisible();
  await expect(page.getByRole('tabpanel').first()).not.toContainText(/sq ft|sq m|m²/);

  // The Calibrate tool: two points 4,000 plan units apart, which are 400 pixels of the picture.
  await page.getByRole('button', { name: /Calibrate/ }).click();
  for (const [x, y] of [
    [0, 1_500],
    [4_000, 1_500],
  ] as const) {
    const p = await at(page, x, y);
    await page.mouse.click(p.x, p.y);
    await page.waitForTimeout(400);
  }
  const dialog = page.getByRole('dialog', { name: 'Set the scale' });
  await dialog.getByLabel('Real length').fill('6 m');
  await expect(dialog.getByTestId('calib-readout')).toHaveText(
    /You picked \d+ px, you typed 6,000 mm\./,
  );
  await dialog.getByRole('button', { name: 'Set scale' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText(/Not scaled yet/)).toHaveCount(0);
  await expect(page.getByRole('tabpanel').first()).toContainText(/sq ft|sq m|m²/);
});
