import { expect, test, type Page } from '@playwright/test';
import {
  STUB,
  expectNoSeriousAxe,
  newProjectFromSample,
  noSidewaysScroll,
  useWorkspaceStub,
} from './ai-workspace-helpers';

/** The generation requests this test's page made, in order. */
async function generations(page: Page, key: string) {
  const all = (await (await page.request.get(`${STUB}/e2e/ws-calls?key=${key}`)).json()) as {
    method: string;
    path: string;
    body: { settings: Record<string, unknown>; photo_pass?: string; base_version_id?: string };
  }[];
  return all.filter((c) => c.method === 'POST' && c.path.endsWith('/generations'));
}

async function openSettings(page: Page) {
  const toggle = page.getByRole('button', { name: 'Settings', exact: true });
  if (await toggle.isVisible()) await toggle.click();
  return page.getByTestId('ws-jobs');
}

async function closeSettings(page: Page) {
  const close = page.getByRole('button', { name: 'Close' });
  if (await close.isVisible()) await close.click();
}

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
  const jobs = await openSettings(page);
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
  expect(await generations(page, key)).toHaveLength(0);
  await closeSettings(page);
  await page.locator('button[data-action]').click();
  await expect(page.getByText('Your designs are ready')).toBeVisible({ timeout: 60_000 });
  const sent = await generations(page, key);
  expect(sent).toHaveLength(1);
  expect(sent[0]!.body.settings).toMatchObject({ job: 'redesign', keep_furniture: false });
  await expect(page.getByRole('option').first()).toContainText('Redesigned room');
});

test('workspace jobs: an empty room is suggested, confirmed and captioned', async ({ page }) => {
  test.setTimeout(120_000);
  const key = await useWorkspaceStub(page, 'jobsempty');
  await newProjectFromSample(page);
  const jobs = await openSettings(page);
  const question = jobs.getByTestId('ws-empty-question');
  await expect(question).toContainText('This looks like an empty room. Is that right?');
  await question.getByRole('button', { name: 'Yes', exact: true }).click();
  await expect(question).toHaveCount(0);
  await expect(jobs.getByRole('radio', { name: 'Furnish an empty room' })).toBeChecked();
  await expect(jobs.getByRole('radio', { name: 'Moderate' })).toBeChecked();
  expect(await generations(page, key)).toHaveLength(0);
  await closeSettings(page);
  await page.locator('button[data-action]').click();
  await expect(page.getByText('Your designs are ready')).toBeVisible({ timeout: 60_000 });
  const sent = await generations(page, key);
  expect(sent).toHaveLength(1);
  expect(sent[0]!.body.settings).toMatchObject({ job: 'furnish', room_state: 'finished_empty' });
  await expect(page.getByRole('option').first()).toContainText('Furnished empty room');
});

test('workspace jobs: renovating a bare room waits for a choice between the passes', async ({
  page,
}) => {
  test.setTimeout(150_000);
  const key = await useWorkspaceStub(page, 'jobsempty');
  await newProjectFromSample(page);
  const jobs = await openSettings(page);
  await jobs.getByRole('button', { name: 'More ways' }).click();
  await jobs.getByRole('radio', { name: 'Renovate a bare room' }).click();
  await expect(jobs).toContainText('This uses 2 designs, 1 for each step.');
  await closeSettings(page);
  await page.locator('button[data-action]').click();
  const onward = page.getByRole('button', { name: 'Continue from this' });
  await expect(onward).toBeEnabled({ timeout: 60_000 });
  // The first pass only clears the room; nothing else starts by itself.
  let sent = await generations(page, key);
  expect(sent).toHaveLength(1);
  expect(sent[0]!.body).toMatchObject({
    photo_pass: 'clear',
    settings: { photo_flow: 'room_renovation' },
  });
  await onward.click();
  await expect.poll(async () => (await generations(page, key)).length).toBe(2);
  sent = await generations(page, key);
  expect(sent[1]!.body.photo_pass).toBeUndefined();
  expect(sent[1]!.body.base_version_id).toBeTruthy();
});
