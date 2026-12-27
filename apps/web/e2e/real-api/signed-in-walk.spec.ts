import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { query } from './db';
import { must, PHONES, signInBrowser, WEB } from './helpers';

/**
 * A signed-in walk of the website on the real server: the member pages a person sees, with the MVP
 * switches on, each with a picture to look at (CI keeps them as `real-api-shots`). TEST data only.
 */
test.skip(({ viewport }) => (viewport?.width ?? 0) < 1000, 'desktop only');

const SHOTS = process.env.REAL_API_LOG_DIR && join(process.env.REAL_API_LOG_DIR, 'shots');
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
}

/**
 * As on staging: every feature on for this file only, but the ones staging keeps off (a lawyer, a
 * founder decision or a missing key). The other flows keep the switches they were written with.
 */
const KEPT_OFF = [
  'ai_workspace_segmentation',
  'cost_estimation',
  'credits',
  'dark_theme',
  'dataset_signals',
  'licensed_content',
  'mvx_ai_object_edit',
  'mvx_ai_references',
  'mvx_member_publish',
  'mvx_moodboard_assist',
  'mvx_moodboard_cutout',
  'mvx_onboarding_intent',
  'mvx_photo_answers_public',
  'mvx_plan_site_inside_face',
  'mvx_publish_v2',
  'mvx_reviews',
  'mvx_rights_notice',
  'portfolio_consent',
  'smc_board_discovery',
  'smc_canvas_polish',
].map((k) => `features.${k}`);
let before: { key: string; value: unknown }[] = [];
test.beforeAll(async () => {
  before = await query(
    `SELECT key, value FROM settings WHERE key LIKE 'features.%' AND NOT key = ANY($1)`,
    [KEPT_OFF],
  );
  await query(
    `UPDATE settings SET value = value || '{"enabled":true}'::jsonb WHERE key = ANY($1)`,
    [before.map((s) => s.key)],
  );
});
test.afterAll(async () => {
  for (const s of before)
    await query(
      `UPDATE settings SET value = value || jsonb_build_object('enabled', $2::boolean) WHERE key = $1`,
      [s.key, (s.value as { enabled?: boolean }).enabled === true],
    );
});

test('a homeowner walks the website signed in', async ({ page }) => {
  test.setTimeout(240_000);
  page.setDefaultTimeout(10_000);
  await signInBrowser(page, PHONES.accessibilityOther, 'Bina Walk');
  const project = await must<{ id: string }>(page, 201, 'POST', '/home-projects', {
    name: 'Walk flat',
  });
  const doc = await must<{ id: string; version: number }>(page, 201, 'POST', '/canvas/documents', {
    title: 'Walk moodboard',
    home_project_id: project.id,
  });
  const element = (type: string, x: number, props: object) => ({
    op: 'create',
    element: {
      id: randomUUID(),
      type,
      parent_id: null,
      z: 1,
      x,
      y: 0,
      w: 160,
      h: 160,
      rotation: 0,
      locked: false,
      hidden: false,
      props,
    },
  });
  await must(page, 200, 'POST', `/canvas/documents/${doc.id}/ops`, {
    base_version: doc.version,
    ops: [
      element('swatch', 0, { name: 'Terracotta', hex: '#C2410C' }),
      element('sticky', 200, { text: 'Keep the window seat' }),
    ],
  });
  const see = async (path: string, name: string) => {
    await page.goto(`${WEB}${path}`);
    // Only so the picture is of a settled page; what must be there is checked by name.
    await page.waitForLoadState('networkidle').catch(() => undefined);
    await shot(page, name);
  };
  /** A failed part fails the test, and the parts after it still run. */
  const part = (name: string, body: () => Promise<void>) =>
    test.step(name, async () => {
      const failed = await body().then(
        () => null,
        (e: unknown) => String(e),
      );
      if (failed) await shot(page, `failed-${name.replace(/\W+/g, '-')}`);
      expect.soft(failed, name).toBeNull();
    });

  await part('Home and Create', async () => {
    await see('/home', '01-home');
    await expect.soft(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.getByRole('button', { name: 'Create' }).first().click();
    await shot(page, '02-create');
    await expect.soft(page.getByText('Upload a plan').first()).toBeVisible();
    await page.keyboard.press('Escape');
  });

  await part('Account', async () => {
    await see('/account', '03-account');
    for (const name of ['Your taste', 'Work with Tatva as a professional'])
      await expect.soft(page.getByRole('link', { name })).toBeVisible();
    await see('/account/taste', '05-taste');
    await expect.soft(page.getByRole('heading', { level: 1, name: 'Your taste' })).toBeVisible();
    await see('/professionals/register', '06-register');
    await expect
      .soft(page.getByRole('heading', { level: 1, name: 'Work with Tatva as a professional' }))
      .toBeVisible();
    await see('/studio/ai/usage', '07-usage');
  });

  await part('Projects', async () => {
    await see('/projects', '08-projects');
    await see(`/projects/${project.id}`, '09-project');
    await expect.soft(page.getByText('Walk flat').first()).toBeVisible();
    await see(`/studio/plan?upload=1&project=${project.id}`, '10-upload-plan');
    await expect.soft(page.getByRole('button', { name: 'Choose a file' })).toBeVisible();
  });

  await part('Moodboards', async () => {
    await see('/canvas', '11-moodboards');
    await expect.soft(page.getByText('Walk moodboard').first()).toBeVisible();
    await see('/canvas/templates', '12-templates');
    await expect.soft(page.getByText(/canvas/i)).toHaveCount(0);
    await see(`/canvas/${doc.id}`, '13-moodboard');
    await page.getByRole('button', { name: 'Colours' }).click();
    await expect.soft(page.getByRole('button', { name: 'Share palette' })).toBeVisible();
    await shot(page, '14-palette');
    await page.keyboard.press('Escape');
    await page.getByTestId('canvas-notes').click();
    await expect.soft(page.getByTestId('moodboard-notes')).toContainText('Keep the window seat');
    await shot(page, '15-notes');
  });

  await part('Ideas, Library, Inbox', async () => {
    for (const [path, name] of [
      ['/ideas', '16-ideas'],
      ['/library', '17-library'],
      ['/boards', '18-boards'],
      ['/inbox', '19-inbox'],
      ['/notifications', '20-notifications'],
      ['/professionals', '21-professionals'],
    ] as const) {
      await see(path, name);
      await expect.soft(page.getByRole('heading').first()).toBeVisible();
    }
  });

  await part('The professional side', async () => {
    await see('/professionals/register', '30-register');
    await page.getByRole('button', { name: 'Add professional to my account' }).click();
    await expect(page.getByTestId('step-heading')).toBeVisible();
    await shot(page, '31-register-first-step');
    for (const [path, name] of [
      ['/home', '32-pro-home'],
      ['/pro', '33-pro-clients'],
      ['/pro/quotes', '34-pro-quotes'],
      ['/pro/quotes/details', '35-pro-business'],
      ['/pro/quotes/rates', '36-pro-rates'],
      ['/pro/questions', '37-pro-questions'],
      ['/portfolio', '38-portfolio'],
      ['/account/portfolio-import', '39-import'],
      ['/professionals/checklist', '40-checklist'],
      ['/professionals/shortlist', '41-shortlist'],
      ['/professionals/look', '42-look'],
      ['/account', '43-account-both'],
    ] as const) {
      await see(path, name);
      await expect.soft(page.getByRole('heading').first(), path).toBeVisible();
      // Registration was not started: no page may be a dead end.
      await expect.soft(page.getByText(/could not load|couldn.t load/i), path).toHaveCount(0);
    }
    await page.getByRole('button', { name: 'Switch to homeowner' }).click();
    await page.waitForURL('**/home');
    await expect(page.getByRole('heading', { name: 'Your day' })).toHaveCount(0);
  });
});
