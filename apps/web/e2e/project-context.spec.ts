import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
  expectNoSeriousAxe,
  noSidewaysScroll,
  STUB,
  useWorkspaceStub,
  WORKSPACE,
} from './ai-workspace-helpers';

/**
 * INT-01: each web tool names the project it saves into, with a way back to it. Against the stub
 * (TEST FIXTURES only), with CANVAS_E2E=on. Screenshots at 1440, 834 and 390 px to INT01_SHOTS.
 */
const SHOTS = process.env.INT01_SHOTS;
const BASE = 'http://localhost:3000';
const PROJECT = '00000000-0000-4000-8000-00000000a010';
const NAME = 'Open Our flat in Whitefield, Bengaluru';
test.skip(process.env.CANVAS_E2E !== 'on', 'CANVAS_E2E=on only');

test.beforeEach(async ({ context }, info) => {
  test.skip(info.project.name !== 'desktop', 'one run');
  await context.addCookies([
    {
      name: '__Host-tatva_member',
      value: 'e2e-canvas',
      domain: 'localhost',
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
});

const toStub = (page: Page, path: string) =>
  page.route(path, async (route) => {
    const u = new URL(route.request().url());
    const response = await route.fetch({ url: `${STUB}${u.pathname}${u.search}` });
    await route.fulfill({ response });
  });

const chip = (page: Page) => page.getByTestId('project-context-chip');

/** Named, a full-size target that leads to the project, and nothing pushed sideways. */
async function namesTheProject(page: Page, shot: string, reveal = async () => {}) {
  for (const width of [1440, 834, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await reveal();
    await expect(chip(page)).toBeVisible();
    await expect(chip(page)).toHaveText(NAME);
    expect((await chip(page).boundingBox())!.height).toBeGreaterThanOrEqual(48);
    expect(await noSidewaysScroll(page)).toBe(true);
    if (!SHOTS) continue;
    mkdirSync(SHOTS, { recursive: true });
    await chip(page).scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SHOTS}/${shot}-${width}.png` });
  }
  await expect(chip(page)).toHaveAttribute('href', `/projects/${PROJECT}`);
  await expectNoSeriousAxe(page);
}

for (const [name, path] of [
  ['canvas', '/canvas'],
  ['templates', '/canvas/templates'],
] as const)
  test(`${name}: names the project the member came from`, async ({ page }) => {
    await toStub(page, '**/api/v1/**');
    await page.goto(`${BASE}${path}?project=${PROJECT}`);
    await namesTheProject(page, name);
  });

test('Tatva AI start: names a project only once the member picks it', async ({ page }) => {
  await useWorkspaceStub(page, 'studio');
  await toStub(page, '**/api/v1/me/projects');
  await toStub(page, '**/api/v1/home-projects/*/context*');
  await page.goto(`${WORKSPACE}?new=1`);
  const picker = page.getByTestId('home-project-picker').getByRole('combobox');
  await expect(picker).toHaveValue('');
  await expect(chip(page)).toHaveCount(0);
  await picker.selectOption(PROJECT);
  // Below 1024 px the picker, and the name under it, are in the Settings drawer.
  await namesTheProject(page, 'tatva-ai-start', async () => {
    if ((page.viewportSize()?.width ?? 1440) >= 1024) return;
    const settings = page.getByRole('button', { name: 'Settings', exact: true });
    // Until it is a dialog the panel is still on its way into the drawer: after a resize it shows
    // for a moment before it closes, so being visible does not yet mean it is open.
    await expect(async () => {
      if ((await page.locator('#ws-settings').getAttribute('role')) !== 'dialog')
        await settings.click({ timeout: 1_000 });
      await expect(page.locator('#ws-settings')).toHaveRole('dialog', { timeout: 1_000 });
    }).toPass({ timeout: 10_000 });
  });
});
