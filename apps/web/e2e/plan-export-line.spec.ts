import { expect, test } from '@playwright/test';
import { applyPlanCommand, createBlankPlan, sceneGeometryHash } from '@tatva/design';
import { openAccountPlan, NOW, PLAN } from './plan-gates-helpers';

// PS-04 (section 6): an export says whether it matches the plan on screen. A DXF is made here from
// the plan as it is; a drawing PDF is made by the server from a saved version and can be older.
test.skip(process.env.PLAN_GATES_E2E !== 'on', 'plan gates run only (PLAN_GATES_E2E=on)');

const room = (w_mm: number) =>
  applyPlanCommand(createBlankPlan('Home'), {
    type: 'add_rect_room',
    x_mm: 0,
    y_mm: 0,
    w_mm,
    h_mm: 4_000,
    name: 'Living',
    room_type: 'living',
  });

test('a file names itself current, or made from an earlier version', async ({ page }) => {
  const hash = { value: await sceneGeometryHash(room(5_000)) };
  await openAccountPlan(page, room(5_000), (method, path) =>
    method === 'POST' && path === `/plans/${PLAN}/exports/sheets`
      ? {
          status: 201,
          body: {
            id: '55555555-5555-4555-8555-555555555555',
            plan_id: PLAN,
            version: 1,
            kind: 'sheets',
            status: 'ready',
            stage: 'ready',
            progress_done: 1,
            progress_total: 1,
            page_count: 1,
            byte_size: 10,
            file_name: 'Home.pdf',
            url: 'https://files.example.test/home.pdf',
            url_expires_at: NOW,
            failure_reason: null,
            geometry_hash: hash.value,
            created_at: NOW,
          },
        }
      : null,
  );
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: /DXF/ }).first().click();
  await download;
  await expect(dialog.getByText(/Matches the plan on screen \(checked /)).toBeVisible();

  const sheets = dialog.getByTestId('sheets-card');
  await sheets.getByRole('button', { name: 'Make drawing sheets' }).click();
  await expect(sheets.getByText(/Matches the plan on screen/)).toBeVisible();

  // The same request once the plan has moved on: the server's file is of the earlier shape.
  hash.value = await sceneGeometryHash(room(4_000));
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await sheets.getByRole('button', { name: /^Make/ }).click();
  await expect(sheets.getByText('Made from an earlier version 1.')).toBeVisible();
  await expect(sheets.getByText(/Matches the plan on screen/)).toHaveCount(0);
});
