import { expect, test } from '@playwright/test';
import { applyPlanCommand, createBlankPlan } from '@tatva/design';
import { openAccountPlan, PLAN } from './plan-gates-helpers';

// PS-05 (FR-5, section 6): a refused step says what to fix first, leads to it, and does not hide what
// Tatva checks leave out.
test.skip(process.env.PLAN_GATES_E2E !== 'on', 'plan gates run only (PLAN_GATES_E2E=on)');

test('a refused construction issue leads to the room and to Checks', async ({ page }) => {
  const plan = applyPlanCommand(createBlankPlan('Home'), {
    type: 'add_rect_room',
    x_mm: 0,
    y_mm: 0,
    w_mm: 4_000,
    h_mm: 3_000,
    name: 'Bedroom',
    room_type: 'bedroom',
  });
  const blockers = [
    {
      rule_id: 'PL-GEO-01',
      message: 'Bedroom is not closed by walls.',
      element_ids: [plan.rooms[0]!.id],
    },
  ];
  await openAccountPlan(page, plan, (method, path) =>
    method === 'POST' && path === `/plans/${PLAN}/issues`
      ? {
          status: 409,
          body: {
            error: {
              code: 'PLAN_APPROVAL_NOT_READY',
              message: 'This plan has an error to fix first.',
              request_id: 'r',
              details: {
                reason: 'plan_has_errors',
                transition: 'construction_issue',
                version: 1,
                rule_ids: ['PL-GEO-01'],
                blockers,
                more: 0,
              },
            },
          },
        }
      : null,
  );
  const issue = async () => {
    await page.getByRole('button', { name: 'Earlier versions of this design' }).click();
    await page.getByRole('button', { name: 'Issue drawings' }).click();
    const refusal = page.getByTestId('gate-refusal');
    await expect(refusal).toContainText('Fix these first');
    await expect(refusal).toContainText('do not cover structure, plumbing or electrical');
    return refusal;
  };
  await (await issue()).getByRole('button', { name: 'Bedroom is not closed by walls.' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('complementary', { name: 'Inspector' })).toContainText('Bedroom');

  await (await issue()).getByRole('button', { name: 'Open Checks' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('tab', { name: /^Checks/ })).toHaveAttribute('aria-selected', 'true');
});
