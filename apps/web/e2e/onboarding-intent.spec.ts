import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { useWorkspaceStub } from './ai-workspace-helpers';

/**
 * UX-05 FR-7: web welcome with the intent and interests screens, on the workspace stub with the
 * onboarding and taste routes answered here (stubbed data only). Needs web sign-in on the test
 * server (AI_WORKSPACE_E2E=on), as the G-04 welcome walk does. Screenshots go to UX05_SHOTS.
 */
const PUBLIC = 'http://localhost:3000';
const SHOTS = process.env.UX05_SHOTS;
const WIDTHS = [1440, 820, 390] as const;
const PROJECT = '00000000-0000-4000-8000-0000000000a1';

const taste = {
  rooms: [],
  styles: [],
  trades: [],
  city_slug: null,
  city_name: null,
  budget_band: null,
  role: null,
  onboarding: null,
  show_card: false,
  see_fewer: { styles: [], rooms: [] },
};
const view = {
  taste,
  options: {
    rooms: ['living', 'bedroom', 'kitchen', 'bathroom', 'study'],
    styles: [
      { slug: 'warm-minimal', name: 'Warm minimal', swatch: [] },
      { slug: 'contemporary', name: 'Contemporary', swatch: [] },
    ],
    trades: [],
    cities: [],
  },
};

async function each(page: Page, name: string) {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    const over = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(over).toBeLessThanOrEqual(0);
    if (!SHOTS) continue;
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/${name}-${width}.png`, fullPage: true });
  }
}

test('welcome: intent, interests, Back, then the screen for the intent', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'widths are set in the test');
  test.skip(process.env.AI_WORKSPACE_E2E !== 'on', 'needs WEB_MEMBER_SIGNIN on the test server');
  await useWorkspaceStub(page, 'welcome');
  const sent: { path: string; body: unknown }[] = [];
  // Registered after the stub, so these answer first.
  await page.route('**/api/v1/studio/preferences/taste', async (route) => {
    const req = route.request();
    if (req.method() === 'PUT') sent.push({ path: 'taste', body: req.postDataJSON() as unknown });
    await route.fulfill({ json: view });
  });
  await page.route('**/api/v1/me/onboarding/homeowner', async (route) => {
    const req = route.request();
    if (req.method() !== 'POST')
      return route.fulfill({
        json: {
          needed: true,
          completed: false,
          project_id: null,
          intent: null,
          answers: { city: null, pincode: null, room: null, budget_band: null },
        },
      });
    sent.push({ path: 'finish', body: req.postDataJSON() as unknown });
    await route.fulfill({ json: { project_id: PROJECT, landing: 'just_looking' } });
  });

  const step = () => page.getByTestId('welcome');
  await page.goto(`${PUBLIC}/welcome`);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Agree and continue' }).click();
  await page.getByLabel('Your name').fill('Asha Verma');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('I am planning my home').check();
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(step()).toHaveAttribute('data-step', 'intent');
  await page.getByRole('radio', { name: 'Just looking' }).check();
  await page.getByText('Add details (optional)').click();
  await page.getByLabel('City').fill('Gurugram');
  await each(page, 'web-01-intent');
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page.getByRole('heading', { name: 'Pick what you like' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Skip' })).toBeVisible();
  await each(page, 'web-02-interests');
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('radio', { name: 'Just looking' })).toBeChecked();
  expect(sent).toEqual([]);
  await page.getByRole('button', { name: 'Continue' }).click();

  for (const name of ['Living room', 'Bedroom', 'Warm minimal'])
    await page.getByRole('checkbox', { name }).check();
  await page.getByRole('button', { name: 'Finish' }).click();
  await page.waitForURL(`${PUBLIC}/ideas`);
  expect(sent).toEqual([
    {
      path: 'taste',
      body: {
        rooms: ['living', 'bedroom'],
        styles: ['warm-minimal'],
        role: 'homeowner',
        onboarding: 'done',
      },
    },
    { path: 'finish', body: { intent: 'just_looking', city: 'Gurugram' } },
  ]);
});
