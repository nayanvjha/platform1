import { expect, test } from '@playwright/test';
import {
  STUB,
  expectNoSeriousAxe,
  newProjectFromSample,
  noSidewaysScroll,
  useWorkspaceStub,
} from './ai-workspace-helpers';

/**
 * AI-04: the two plain jobs on the web against the stateful stub (no model is ever called; the
 * reading and results are TEST FIXTURES).
 */
test('workspace jobs: keep my furniture, what stays, one generate and the caption', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const key = await useWorkspaceStub(page, 'jobs');
  await newProjectFromSample(page);
  const toggle = page.getByRole('button', { name: 'Settings', exact: true });
  if (await toggle.isVisible()) await toggle.click();
  const jobs = page.getByTestId('ws-jobs');
  await expect(jobs.getByRole('radio', { name: 'Furnish an empty room' })).toBeVisible();
  await jobs.getByRole('radio', { name: 'Redesign what is there' }).click();
  // The reading says furnished, so choosing Furnish warns and offers the other job.
  await jobs.getByRole('radio', { name: 'Furnish an empty room' }).click();
  await expect(page.getByTestId('ws-furnished-warning')).toBeVisible();
  await jobs.getByRole('radio', { name: 'Redesign what is there' }).click();
  await expect(page.getByTestId('ws-furnished-warning')).toHaveCount(0);
  const keep = jobs.getByRole('switch', { name: 'Keep my furniture' });
  await expect(keep).toBeChecked();
  await expect(jobs).toContainText('What stays:');
  await keep.uncheck();
  await expect(jobs).toContainText('Tatva AI may replace the furniture.');
  await jobs.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('jobs.png'), fullPage: true });
  expect(await noSidewaysScroll(page)).toBe(true);
  await expectNoSeriousAxe(page);

  // Choosing a job spends nothing: the only run is the one Generate asks for.
  const calls = async () =>
    (
      (await (await page.request.get(`${STUB}/e2e/ws-calls?key=${key}`)).json()) as {
        method: string;
        path: string;
        body: { settings?: Record<string, unknown> };
      }[]
    ).filter((c) => c.method === 'POST' && c.path.endsWith('/generations'));
  expect(await calls()).toHaveLength(0);
  const close = page.getByRole('button', { name: 'Close' });
  if (await close.isVisible()) await close.click();
  await page.locator('button[data-action]').click();
  await expect(page.getByText('Your designs are ready')).toBeVisible({ timeout: 60_000 });
  const sent = await calls();
  expect(sent).toHaveLength(1);
  expect(sent[0]!.body.settings).toMatchObject({ job: 'redesign', keep_furniture: false });
  await expect(page.getByRole('option').first()).toContainText('Redesigned room');
});
