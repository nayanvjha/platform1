import { expect, test, type Page } from '@playwright/test';
import {
  STUB,
  expectNoSeriousAxe,
  newProjectFromSample,
  noSidewaysScroll,
  openVersions,
  useWorkspaceStub,
} from './ai-workspace-helpers';

/**
 * AI-06: Surfaces and light on the web against the stateful stub's `surfaces` scenario. Pictures,
 * colours and versions are TEST FIXTURES; no model is ever called.
 */
const act = (page: Page, name: string) => page.locator(`[data-surface-action="${name}"]`);

async function presses(page: Page, key: string) {
  const all = (await (await page.request.get(`${STUB}/e2e/ws-calls?key=${key}`)).json()) as {
    method: string;
    path: string;
    body: { confirmed_uses: number; surfaces: { label: string }[] };
  }[];
  return all.filter((c) => c.method === 'POST' && c.path.endsWith('/surface-edits'));
}

test('mark a wall, see the cost, preview, then apply', async ({ page }, info) => {
  test.setTimeout(120_000);
  const key = await useWorkspaceStub(page, 'surfaces');
  await newProjectFromSample(page);
  await page.locator('button[data-action]').click();
  await expect(page.getByText('Your designs are ready')).toBeVisible({ timeout: 60_000 });
  await openVersions(page);
  await page.locator('button[data-edit-action="surfaces"]').click();
  const panel = page.locator('[data-surface-panel]');
  await expect(panel).toBeVisible();

  await act(page, 'mark').click();
  const layer = page.locator('svg[data-tool]');
  const box = (await layer.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.4, { steps: 6 });
  await page.mouse.up();
  await act(page, 'mark-done').click();
  await panel.locator('button[aria-pressed]').first().click();
  // On a phone or tablet the choices are a drawer over the picture: marking closed it and came back.
  await expect(panel).toBeVisible();
  const drawer = page.locator('#ws-settings[role="dialog"]');
  if (await drawer.isVisible()) {
    await page.keyboard.press('Escape');
    await expect(drawer).toBeHidden();
  }
  await act(page, 'preview').click();
  await expect(page.locator('[data-surface-cost]')).toHaveText('This uses 1 edit. 10 left.');
  expect(await presses(page, key)).toHaveLength(0);
  await page.screenshot({ path: info.outputPath('surfaces.png') });
  expect(await noSidewaysScroll(page)).toBe(true);
  await expectNoSeriousAxe(page);

  await act(page, 'make').click();
  await expect(page.locator('[data-surface-result]')).toContainText('Came out as', {
    timeout: 60_000,
  });
  await act(page, 'apply').click();
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('Applied. The earlier picture is still in History.');
  const sent = await presses(page, key);
  expect(sent).toHaveLength(1);
  expect(sent[0]!.body).toMatchObject({ confirmed_uses: 1, surfaces: [{ label: 'walls' }] });
});
