import { expect, test, type Page } from '@playwright/test';
import {
  expectNoSeriousAxe,
  narrow,
  newProjectFromSample,
  noSidewaysScroll,
  useWorkspaceStub,
} from './ai-workspace-helpers';

/**
 * AI-02: a design that changes the room. The stub answers as the API does with blocking on (`held`)
 * and in report mode (`roomcheck`); the real check, the second drawing and the returned use are
 * proved against the worker in `apps/api/test/ai/gate-refund.e2e.test.ts`.
 */

const designs = (page: Page) => page.locator('li[role="option"]');
const generate = (page: Page) => page.locator('button[data-action]');

test('blocking: drawn once more, then held, with the use returned and a way on', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await useWorkspaceStub(page, 'held');
  const said: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/v1/workspace/projects/'))
      said.push(r.headers()['x-tatva-client-features'] ?? '');
  });
  await newProjectFromSample(page);
  const line = page.getByText(/Uses 1 of \d+ left/).first();
  const before = await line.textContent();
  await generate(page).click();
  await expect(page.getByText('Trying once more')).toBeVisible({ timeout: 30_000 });

  const held = page.locator('[data-stage="held"]');
  await expect(held).toBeVisible({ timeout: 40_000 });
  await expect(held.getByRole('alert')).toContainText('None of the designs kept your room.');
  await expect(held.getByRole('alert')).toContainText(/used/i);
  await expect(line).toHaveText(before!);
  // No picture is offered: the design strip is not there.
  await expect(designs(page)).toHaveCount(0);
  expect(said.every((h) => h.split(',').includes('ai_gate'))).toBe(true);
  expect(await noSidewaysScroll(page)).toBe(true);
  await expectNoSeriousAxe(page);

  const why = held.getByRole('button', { name: 'Why was this not shown?' });
  await why.click();
  const sheet = page.getByRole('dialog', { name: 'Why was this not shown?' });
  await expect(sheet).toContainText('We compare each design with your photo before you see it.');
  await expect(sheet).toContainText('the window was not where it is in your photo');
  await sheet.getByRole('button', { name: 'Got it' }).click();
  await expect(sheet).toBeHidden();
  await expect(why).toBeFocused();

  await held.getByRole('button', { name: 'Change what stays' }).click();
  await expect(page.locator('[data-stays] [role="radio"][aria-checked="true"]')).toBeFocused();
  if (narrow(page)) await page.keyboard.press('Escape');
  await held.getByRole('button', { name: 'Try again' }).click();
  await expect(held).toBeHidden();
});

test('report only: the design is shown with a chip and a note', async ({ page }) => {
  test.setTimeout(90_000);
  await useWorkspaceStub(page, 'roomcheck');
  await newProjectFromSample(page);
  await generate(page).click();
  const first = designs(page).first();
  await expect(first).toContainText('Some layout change', { timeout: 40_000 });
  await expect(page.locator('[data-stage="held"]')).toHaveCount(0);
  await first.click();
  const note = page.locator('[data-room-verdict="drifted"]');
  await expect(note).toContainText('Some changes to the room layout');
  await expect(note).toContainText('This check is only a note. It did not hide any design.');
  await expectNoSeriousAxe(page);
});
