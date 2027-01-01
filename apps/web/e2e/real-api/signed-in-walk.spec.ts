import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { query } from './db';
import {
  bearerMember,
  must,
  PHONES,
  routeToRealApi,
  signInBrowser,
  tenDigits,
  WEB,
} from './helpers';
import { TEST_CODE } from './stack-config';

const BENCHMARK = JSON.parse(
  readFileSync(
    join(__dirname, '../../../../packages/design/src/plan/fixtures/benchmark-home.json'),
    'utf8',
  ),
) as unknown;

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

function walker(page: Page) {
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
  return { see, part };
}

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
  const { see, part } = walker(page);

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

  // PS-06 AC-5: at most two presses from the project to its plan.
  await part('A plan opens from its project in one press', async () => {
    const plan = await must<{ id: string }>(page, 201, 'POST', '/plans', {
      scene: BENCHMARK,
      project_id: project.id,
    });
    await see(`/projects/${project.id}`, '10b-project-with-plan');
    await page.getByRole('link', { name: /^Open plan: / }).click();
    await page.waitForURL((u) => u.searchParams.get('plan') === plan.id);
    // The plan itself is drawn, not only its address opened.
    await expect(page.locator('svg').getByText('Kitchen').first()).toBeVisible({ timeout: 30_000 });
    await shot(page, '10c-plan-opened');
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
    await page.getByRole('button', { name: 'Share palette' }).click();
    await expect
      .soft(page.getByRole('link', { name: 'Download palette (PNG)' }))
      .toBeVisible({ timeout: 45_000 });
    await shot(page, '14b-palette-ready');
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
  });

  await part('An architect registers', async () => {
    const save = () => page.getByRole('button', { name: 'Save and continue' }).click();
    const step = (n: number) =>
      expect(page.getByText(new RegExp(`^Step ${n} of 6`)).first()).toBeVisible();
    await see('/professionals/register', '50-step-1');
    await page.getByRole('radio', { name: 'Architect' }).check();
    await save();
    await expect
      .soft(page.getByText('Enter your Council of Architecture registration number to continue.'))
      .toBeVisible();
    await page.getByLabel('Council of Architecture').fill('CA/2019/12345');
    await shot(page, '51-step-1-number');
    await save();
    await step(2);
    await page.getByRole('checkbox').first().check();
    await shot(page, '52-step-2');
    await save();
    await step(3);
    await shot(page, '53-step-3');
    await save();
    await step(4);
    await page.getByRole('checkbox', { name: /lakh/ }).first().check();
    await page.getByRole('checkbox', { name: 'English' }).check();
    await shot(page, '54-step-4');
    await save();
    // Styles are optional, and the test database has none.
    await step(5);
    await shot(page, '55-step-5');
    await save();
    await step(6);
    await shot(page, '56-step-6');
    for (const [path, name] of [
      ['/home', '57-registered-home'],
      ['/pro', '58-registered-leads'],
      ['/professionals/checklist', '59-registered-checklist'],
      ['/pro/quotes/details', '60-registered-business'],
      ['/pro/quotes/rates', '61-registered-rates'],
      ['/portfolio', '62-registered-portfolio'],
      ['/account/portfolio-import', '63-registered-import'],
      ['/account/jobs', '65-registered-jobs'],
    ] as const) {
      await see(path, name);
      await expect.soft(page.getByRole('heading').first(), path).toBeVisible();
      await expect.soft(page.getByText('Register your work first'), path).toHaveCount(0);
      await expect.soft(page.getByText(/could not load|couldn.t load/i), path).toHaveCount(0);
    }
  });

  await part('Leads', async () => {
    await page.goto(`${WEB}/home`);
    const leads = page.getByRole('link', { name: 'Leads', exact: true });
    await expect(leads).toHaveCount(1);
    await leads.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Leads' })).toBeVisible();
    await expect(leads).toHaveAttribute('aria-current', 'page');
    await shot(page, '64-leads');
  });

  await part('Leads stay readable offline (HZ-10 FR-7)', async () => {
    await page.goto(`${WEB}/pro`);
    await expect(page.getByRole('heading', { level: 1, name: 'Leads' })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await page.context().setOffline(true);
    try {
      await expect(
        page.getByText('You are offline. These are your leads as last loaded.'),
      ).toBeVisible();
      await shot(page, '66-leads-offline');
    } finally {
      await page.context().setOffline(false);
    }
  });

  await part('Back to the homeowner side', async () => {
    await page.goto(`${WEB}/account`);
    await page.getByRole('button', { name: 'Switch to homeowner' }).click();
    await page.waitForURL('**/home');
    await expect(page.getByRole('heading', { name: 'Your day' })).toHaveCount(0);
  });
});

const HOME_PICTURES = resolve(process.cwd(), '../mobile/assets/home');

/** A verified professional with one published project of three pictures, through the real routes. */
async function publishedWork(request: APIRequestContext) {
  const pro = await bearerMember(request, PHONES.estimatePro, 'Ravi Builder', 'professional');
  const [cat] = await query<{ id: string }>(`SELECT id FROM categories WHERE slug = 'carpenters'`);
  // The estimate flow uses this number too, so the profile may be there already.
  const [had] = await query<{ id: string }>(`SELECT id FROM professionals WHERE user_id = $1`, [
    pro.userId,
  ]);
  const { id: proId } =
    had ??
    (await pro.ok<{ id: string }>(201, 'POST', '/professionals/me', {
      primary_category_id: cat!.id,
    }));
  // Verification is a staff decision; it is recorded directly, as the API tests do.
  await query(
    `UPDATE professionals SET verification_status = 'verified', verified_at = now() WHERE id = $1`,
    [proId],
  );
  const base = '/professionals/me/portfolio-projects';
  const work = await pro.ok<{ id: string }>(201, 'POST', base, {
    title: 'Warm family home',
    room_type: 'living',
    rights_confirmed: true,
  });
  for (const name of ['ai-after.jpg', 'canvas.jpg', 'professionals.jpg']) {
    const bytes = readFileSync(join(HOME_PICTURES, name));
    const made = await pro.ok<{
      file_id: string;
      upload: { url: string; fields: Record<string, string> };
    }>(201, 'POST', '/files', {
      purpose: 'portfolio',
      mime: 'image/jpeg',
      size_bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    });
    const form = new FormData();
    for (const [k, v] of Object.entries(made.upload.fields)) form.append(k, v);
    form.append('file', new Blob([new Uint8Array(bytes)]));
    expect((await fetch(made.upload.url, { method: 'POST', body: form })).status).toBe(204);
    await pro.ok(202, 'POST', `/files/${made.file_id}/complete`);
    await expect
      .poll(
        async () =>
          (
            await query<{ s: string }>(
              `SELECT moderation_status::text AS s FROM files WHERE id = $1`,
              [made.file_id],
            )
          )[0]?.s,
        { timeout: 30_000 },
      )
      .toBe('approved');
    await pro.ok(201, 'POST', `${base}/${work.id}/images`, { file_id: made.file_id });
  }
  await pro.ok(200, 'PATCH', `${base}/${work.id}`, { status: 'published' });
  // A complete profile (`mvx_pro_gate`): only such a professional's pictures are shown in Ideas.
  await query(
    `UPDATE professionals
        SET headline = 'Carpenter for family homes', languages = '{en}', budget_bands = '{5_to_15l}',
            bio = 'TEST profile. We design, make and fit wardrobes, kitchens and living room furniture for family homes in Gurugram.',
            cover_file_id = (SELECT pi.file_id FROM portfolio_images pi WHERE pi.project_id = $2 LIMIT 1)
      WHERE id = $1`,
    [proId, work.id],
  );
  await query(
    `INSERT INTO professional_pincodes (professional_id, pincode) VALUES ($1, '122001')
     ON CONFLICT DO NOTHING`,
    [proId],
  );
  return { pro, proId };
}

/** UX-06, UX-07 FR-8, UX-08 FR-3 and FR-4, INT-01 FR-5, PS-06 section 6. */
test('a visitor saves ideas, then turns them into a project', async ({ page, request }) => {
  test.setTimeout(240_000);
  page.setDefaultTimeout(10_000);
  const { pro, proId } = await publishedWork(request);
  const ideas = await query<{ id: string }>(
    `SELECT idea_id AS id FROM ideas_eligible WHERE professional_id = $1`,
    [proId],
  );
  expect(ideas).toHaveLength(3);
  const { see, part } = walker(page);
  await routeToRealApi(page);

  await part('Save while signed out, sign in, and it is saved', async () => {
    await see(`/ideas/${ideas[0]!.id}`, '70-idea-signed-out');
    await page.getByRole('button', { name: 'Save to a board' }).click();
    await page.waitForURL('**/sign-in**');
    await page.waitForLoadState('networkidle');
    await page.getByLabel('Mobile number').fill(tenDigits(PHONES.accessibility));
    await page.getByRole('button', { name: 'Send code' }).click();
    await page.getByLabel('6 digit code').fill(TEST_CODE);
    await page.getByRole('button', { name: 'Sign in' }).click();
    const agree = page.getByRole('button', { name: 'Agree and continue' });
    const saved = page.getByText(/^Saved to /).first();
    const name = page.getByLabel('Your name');
    await expect(agree.or(name).or(saved)).toBeVisible();
    if (await agree.isVisible()) {
      await agree.click();
      await expect(name.or(saved)).toBeVisible();
    }
    // A new member is welcomed first, then comes back to the idea they pressed Save on.
    if (await name.isVisible()) {
      await expect.soft(page.getByRole('link', { name: 'Sign in', exact: true })).toHaveCount(0);
      await shot(page, '70b-welcome-name');
      await name.fill('Chitra Walk');
      await page.getByRole('button', { name: 'Continue' }).click();
      await page.getByLabel('I am planning my home').check();
      await shot(page, '70c-welcome-role');
      await page.getByRole('button', { name: 'Continue' }).click();
      await shot(page, '70d-welcome-area');
      await page.getByRole('button', { name: 'Skip' }).click();
    }
    await expect(saved).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(new RegExp(`/ideas/${ideas[0]!.id}`));
    await shot(page, '71-idea-saved-after-sign-in');
  });

  const boards = await must<{ data: { id: string; name: string }[] }>(page, 200, 'GET', '/boards');
  const boardId = boards.data[0]!.id;
  for (const i of ideas.slice(1))
    await must(page, 201, 'POST', `/boards/${boardId}/items`, {
      kind: 'idea',
      portfolio_image_id: i.id,
    });
  for (const text of ['Keep the window seat', 'No dark wood'])
    await must(page, 201, 'POST', `/boards/${boardId}/items`, {
      kind: 'note',
      note_text: text,
    });

  await part('Home shows ideas', async () => {
    await see('/home', '72-home-ideas');
    await expect(page.getByTestId('ideas-rail').getByRole('link')).not.toHaveCount(0);
  });

  await part('Saved becomes a project, and can be taken out', async () => {
    await see('/library', '73-saved');
    await expect(page.getByRole('heading', { name: 'Turn these into a project' })).toBeVisible();
    await page.getByRole('button', { name: 'Create project' }).click();
    await shot(page, '74-convert-sheet');
    await page.getByRole('dialog').getByRole('button', { name: 'Create project' }).click();
    await page.waitForURL('**/projects/**');
    await shot(page, '75-new-project');
    await see('/library', '76-saved-in-project');
    await expect(page.getByText('In project: My home').first()).toBeVisible();
  });

  const mine = await must<{ data: { id: string; name: string }[] }>(
    page,
    200,
    'GET',
    '/me/projects',
  );
  // The hourly job may file the board under "My designs" while this runs (5 minutes past the hour).
  const home = mine.data.find((p) => p.name === 'My home');
  await part('The project stays in view', async () => {
    for (const [path, name] of [
      [`/boards/${boardId}`, '77-board'],
      [`/ideas?project=${home!.id}`, '78-ideas'],
      [`/studio/plan?upload=1&project=${home!.id}`, '79-plan'],
      [`/studio/wall?project=${home!.id}`, '80-wall'],
    ] as const)
      await see(path, name);
    await see(`/boards/${boardId}`, '77-board');
    await expect(page.getByText('My home').first()).toBeVisible();
  });

  await part("Ideas in the member's own order (PT-02 FR-1)", async () => {
    const first = () => page.locator('main a[href*="/ideas/"]').first().getAttribute('href');
    await see('/ideas', '78b-ideas-before-picks');
    const last = ideas.find((i) => i.id !== ideas[0]!.id)!;
    await query(`UPDATE portfolio_images SET room_type = 'kitchen' WHERE id = $1`, [last.id]);
    await query(
      `INSERT INTO user_interests (user_id, axis, key, source)
       SELECT owner_user_id, 'room', 'kitchen', 'chosen' FROM boards WHERE id = $1`,
      [boardId],
    );
    await see('/ideas', '78c-ideas-own-order');
    expect(await first()).toContain(last.id);
  });

  await part('How soon a professional replies (HZ-06 FR-5, HZ-07 FR-2)', async () => {
    await query(
      `UPDATE professionals SET first_reply_sample_size = 12, first_reply_median_s = 10800
        WHERE verification_status = 'verified'`,
    );
    await see('/professionals', '89-directory-reply-time');
    await expect(page.getByText('Usually replies in 3 hours').first()).toBeVisible();
    await page
      .getByRole('link', { name: /Ravi Builder/ })
      .first()
      .click();
    await page.waitForURL(/professionals\/[a-z0-9-]+/);
    await expect(page.getByText('Usually replies in 3 hours').first()).toBeVisible();
    await shot(page, '89b-profile-reply-time');
  });

  await part('Nobody fits the look: tell Tatva what you need (INT-03 FR-8)', async () => {
    await see(`/professionals/look?image=${ideas[0]!.id}&city=pune`, '90-look-none');
    await page.getByRole('button', { name: 'Tell us what you need' }).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByLabel(/Add a note/).fill('A calm bathroom, starting in March');
    await shot(page, '91-look-request');
    await sheet.getByRole('button', { name: 'Send' }).click();
    await expect(page.getByText('Tatva staff will look for someone')).toBeVisible();
    await shot(page, '92-look-request-sent');
    const kept = await query<{ note: string; status: string; trade: string }>(
      `SELECT note, status, trade FROM look_requests`,
    );
    expect(kept).toEqual([
      { note: 'A calm bathroom, starting in March', status: 'new', trade: 'interior-designers' },
    ]);
  });

  await part('Search in each scope (PT-06)', async () => {
    await see('/search?q=warm+family', '84-search-all');
    await expect(page.locator('[data-group=ideas]')).toContainText('Warm family home');
    await see('/search?q=carpenter&scope=professionals', '85-search-professionals');
    await expect(page.locator('[data-group=professionals]')).toContainText('Ravi Builder');
    await see('/search?q=zzqx&scope=professionals', '86-search-none');
    await expect(page.getByTestId('search-empty')).toBeVisible();
    await see('/search?scope=boards', '87-search-boards');
    await page.getByRole('searchbox').first().fill('window seat');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('link', { name: /My first board/ }).first()).toBeVisible();
    await shot(page, '88-search-board-found');
  });

  await part('The fifth thing on a board offers a concept (PT-04 FR-9)', async () => {
    const room = await must<{ id: string }>(page, 201, 'POST', '/boards', { name: 'Fifth board' });
    for (const text of ['One', 'Two', 'Three', 'Four'])
      await must(page, 201, 'POST', `/boards/${room.id}/items`, { kind: 'note', note_text: text });
    await must(page, 201, 'POST', '/home-projects/from-boards', {
      board_ids: [room.id],
      project_id: home!.id,
    });
    // An idea already saved would only offer to move, so it is taken off the first board.
    await query(`DELETE FROM board_items WHERE board_id = $1 AND portfolio_image_id = $2`, [
      boardId,
      ideas[1]!.id,
    ]);
    await see(`/ideas/${ideas[1]!.id}`, '94-before-fifth');
    await page.getByRole('button', { name: 'Save to a board' }).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByLabel('Save to').selectOption({ label: 'Fifth board' });
    await shot(page, '94c-fifth-sheet');
    await sheet.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(sheet).toHaveCount(0);
    await shot(page, '94d-fifth-saved');
    await expect(page.getByText('Ready to turn these into a concept?')).toBeVisible();
  });

  await part('What Tatva remembers opens from the project (INT-07 FR-4)', async () => {
    const [design] = await query<{ id: string }>(
      `INSERT INTO design_projects (owner_user_id, title, room_type, kind, home_project_id)
       SELECT owner_user_id, 'Living room', 'living', 'workspace', $2 FROM boards WHERE id = $1
       RETURNING id`,
      [boardId, home!.id],
    );
    await query(
      `INSERT INTO design_project_memory (project_id, user_id, kind, text, approved_by_member)
       SELECT $2, owner_user_id, 'requirement', 'Keep the window seat', true
         FROM boards WHERE id = $1`,
      [boardId, design!.id],
    );
    await see(`/projects/${home!.id}`, '95-project');
    await page.getByRole('button', { name: 'Brain', exact: true }).click();
    const line = page.getByRole('link', { name: /Tatva remembers 1 thing you approved/ });
    await expect(line).toBeVisible();
    await line.scrollIntoViewIfNeeded();
    await shot(page, '95b-brain-panel');
    await line.click();
    // It opens the designs, where each line is read and removed.
    await page.waitForURL(/\/ai\/workspace/);
    await shot(page, '95c-remembered');
  });

  await part('No connection, and a project that is not theirs (UX-03)', async () => {
    for (const [path, name] of [
      [`/projects/${home!.id}`, 'project'],
      ['/ideas', 'ideas'],
      ['/professionals', 'directory'],
      ['/studio/plan', 'plan-studio'],
    ] as const) {
      await see(path, `96-${name}-online`);
      await page.context().setOffline(true);
      try {
        // Plan Studio fills the screen over the site's strip, so its own bar says it. A trial press
        // fails where something else lies on top; "visible" alone does not.
        const said =
          name === 'plan-studio'
            ? page.getByTestId('studio-offline')
            : page.getByText(/^You are offline/).first();
        await expect.soft(said).toBeVisible();
        await said.click({ trial: true });
        await shot(page, `96b-${name}-offline`);
      } finally {
        await page.context().setOffline(false);
      }
    }
    await see(`/projects/${randomUUID()}`, '96c-project-denied');
  });

  await part('A job sits inside its project', async () => {
    // A first message is written in the app: the website has no route for it.
    // The browser's own code was asked for within the last minute, so wait out the pause between codes.
    await page.waitForTimeout(30_000);
    const app = await bearerMember(request, PHONES.accessibility, 'Chitra Walk', 'homeowner');
    const started = await app.ok<{ conversation: { id: string } }>(201, 'POST', '/conversations', {
      professional_id: proId,
      first_message: { body: 'Can you quote for our living room?', client_msg_id: randomUUID() },
    });
    const conv = started.conversation.id;
    await pro.ok(201, 'POST', `/conversations/${conv}/messages`, {
      body: 'Happy to help with this.',
      client_msg_id: randomUUID(),
    });
    const job = await pro.ok<{ id: string }>(201, 'POST', `/conversations/${conv}/projects`, {
      title: 'Living room',
    });
    await query(`UPDATE projects SET home_project_id = $2 WHERE id = $1`, [job.id, home!.id]);
    await see(`/projects/${home!.id}`, '81-project-with-job');
    await expect.soft(page.getByTestId('job-count')).toHaveText('Jobs with professionals: 1');
    await see(`/projects/${home!.id}/jobs/${job.id}`, '82-job');
    const crumb = page.getByRole('navigation', { name: 'Breadcrumb' });
    await expect.soft(crumb).toContainText('My home');
    await expect.soft(crumb).toContainText('Job with Ravi Builder');
    await see('/projects', '83-projects');
    await expect.soft(page.getByText('My home').first()).toBeVisible();
  });
});
