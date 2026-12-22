import { expect, test, type Route } from '@playwright/test';

/**
 * HZ-04 (web): a professional imports a finished job and asks the client; the homeowner reads the
 * request and agrees, then withdraws. The member shell comes from the stub (SPINE_E2E=on); the
 * portfolio routes are answered per test, because they are covered against the real API by
 * apps/api/test/portfolio-import.e2e.test.ts. No real professional or homeowner is involved.
 */
test.skip(process.env.SPINE_E2E !== 'on', 'SPINE_E2E=on only');

const PUBLIC = 'http://localhost:3000';
const NOW = '2026-12-10T05:00:00.000Z';
const u = (n: number) => `00000000-0000-4000-8000-0000000b${String(n).padStart(4, '0')}`;
const JOB = u(1);
const PHOTO_A = u(2);
const PHOTO_B = u(3);
const PROJECT = u(4);
const REQ = u(5);

const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

test.beforeEach(async ({ context, page }) => {
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const r = await route.fetch({ url: `http://127.0.0.1:4100${url.pathname}${url.search}` });
    await route.fulfill({ response: r });
  });
  await context.addCookies([
    {
      name: '__Host-tatva_member',
      value: 'e2e-spine',
      domain: 'localhost',
      path: '/',
      secure: true,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
});

test('import: choose a job, choose photos, import, save facts, ask the client', async ({
  page,
}) => {
  let imported: unknown = null;
  let patched: unknown = null;
  let stage = 'not_asked';
  await page.route('**/api/v1/professionals/me/importable-jobs', (r) =>
    json(r, 200, {
      data: [
        {
          id: JOB,
          title: 'Kitchen in Whitefield',
          status: 'closed',
          city: 'Whitefield',
          closed_at: NOW,
          photo_count: 2,
        },
      ],
    }),
  );
  await page.route(`**/api/v1/professionals/me/importable-jobs/${JOB}/photos`, (r) =>
    json(r, 200, {
      data: [PHOTO_A, PHOTO_B].map((id) => ({
        file_id: id,
        caption: null,
        thumb_url: null,
        added_at: NOW,
      })),
    }),
  );
  await page.route('**/api/v1/professionals/me/portfolio-projects/import', async (r) => {
    imported = r.request().postDataJSON();
    await json(r, 201, { portfolio_project_id: PROJECT, image_count: 1 });
  });
  const facts = () => ({
    area_sqft: (patched as { area_sqft?: number } | null)?.area_sqft ?? null,
    budget_band: (patched as { budget_band?: string } | null)?.budget_band ?? null,
    scope: (patched as { scope?: string[] } | null)?.scope ?? [],
    source_job: { id: JOB, title: 'Kitchen in Whitefield', status: 'closed' },
    consent_stage: stage,
    done_on_tatva: true,
  });
  await page.route(
    `**/api/v1/professionals/me/portfolio-projects/${PROJECT}/job-facts`,
    async (r) => {
      if (r.request().method() === 'PATCH') patched = r.request().postDataJSON();
      await json(r, 200, facts());
    },
  );
  await page.route(
    `**/api/v1/professionals/me/portfolio-projects/${PROJECT}/consent-requests`,
    async (r) => {
      stage = 'waiting';
      await json(r, 201, {
        id: REQ,
        portfolio_project_id: PROJECT,
        project_id: JOB,
        project_title: 'Kitchen in Whitefield',
        status: 'pending',
        content_current: true,
        requested_at: NOW,
        granted_at: null,
        declined_at: null,
        revoked_at: null,
        cancelled_at: null,
      });
    },
  );

  await page.goto(`${PUBLIC}/account/portfolio-import`);
  await page.getByTestId(`import-job-${JOB}`).click();
  // Nothing is chosen for the professional.
  await expect(page.getByTestId('import-counter')).toHaveText('0 of 2 chosen');
  await expect(page.getByTestId('import-run')).toBeDisabled();
  await page.getByTestId(`import-photo-${PHOTO_A}`).click();
  await expect(page.getByTestId('import-counter')).toHaveText('1 of 2 chosen');
  await page.getByTestId('import-run').click();
  await expect(page.getByTestId('import-facts')).toBeVisible();
  expect(imported).toEqual({
    job_id: JOB,
    image_file_ids: [PHOTO_A],
    title: 'Kitchen in Whitefield',
  });
  await expect(page.getByTestId('import-stage')).toHaveText(
    'Ask your client for permission before you publish.',
  );
  await page.getByLabel('Area in square feet').fill('1200');
  await page.getByRole('button', { name: '5 to 15 lakh' }).click();
  await page.getByRole('button', { name: 'Kitchen only' }).click();
  await page.getByRole('button', { name: 'Save facts' }).click();
  await expect(page.getByTestId('import-note')).toHaveText('Facts saved.');
  expect(patched).toEqual({ area_sqft: 1200, budget_band: '5_to_15l', scope: ['kitchen_only'] });
  await page.getByTestId('import-ask').click();
  await expect(page.getByTestId('import-stage')).toHaveText('Waiting for the client.');
  await expect(page.getByTestId('import-ask')).toBeDisabled();
});

test('import: an area under 50 is refused and nothing is saved', async ({ page }) => {
  let patches = 0;
  await page.route('**/api/v1/professionals/me/importable-jobs', (r) =>
    json(r, 200, {
      data: [
        { id: JOB, title: 'Hall', status: 'handover', city: null, closed_at: null, photo_count: 1 },
      ],
    }),
  );
  await page.route(`**/api/v1/professionals/me/importable-jobs/${JOB}/photos`, (r) =>
    json(r, 200, {
      data: [{ file_id: PHOTO_A, caption: null, thumb_url: null, added_at: NOW }],
    }),
  );
  await page.route('**/api/v1/professionals/me/portfolio-projects/import', (r) =>
    json(r, 201, { portfolio_project_id: PROJECT, image_count: 1 }),
  );
  await page.route(`**/api/v1/professionals/me/portfolio-projects/${PROJECT}/job-facts`, (r) => {
    if (r.request().method() === 'PATCH') patches += 1;
    return json(r, 200, {
      area_sqft: null,
      budget_band: null,
      scope: [],
      source_job: { id: JOB, title: 'Hall', status: 'handover' },
      consent_stage: 'not_asked',
      done_on_tatva: true,
    });
  });
  await page.goto(`${PUBLIC}/account/portfolio-import`);
  await page.getByTestId(`import-job-${JOB}`).click();
  await page.getByTestId(`import-photo-${PHOTO_A}`).click();
  await page.getByTestId('import-run').click();
  await page.getByLabel('Area in square feet').fill('49');
  await page.getByRole('button', { name: 'Save facts' }).click();
  await expect(page.getByText('Between 50 and 100000').first()).toBeVisible();
  expect(patches).toBe(0);
});

test('import: a project the client agreed to is opened from the list and published', async ({
  page,
}) => {
  let sent: unknown = null;
  let stage = 'waiting';
  const project = {
    id: PROJECT,
    title: 'Kitchen in Whitefield',
    status: 'draft',
    moderation_hidden: false,
    public: false,
    public_reason: null,
    cover_image_url: null,
    room_type: 'kitchen',
    locality: null,
    year: 2026,
    image_count: 1,
    ready_image_count: 1,
    held_image_count: 0,
    checking_image_count: 0,
    ai_edited: false,
    rights_confirmed: false,
    sort_order: 1,
    first_published_at: null,
    published_at: null,
    created_at: NOW,
    updated_at: NOW,
  };
  await page.route('**/api/v1/professionals/me/importable-jobs', (r) => json(r, 200, { data: [] }));
  await page.route('**/api/v1/professionals/me/portfolio-projects', (r) =>
    json(r, 200, { data: [project] }),
  );
  await page.route(`**/api/v1/professionals/me/portfolio-projects/${PROJECT}/job-facts`, (r) =>
    json(r, 200, {
      area_sqft: null,
      budget_band: null,
      scope: [],
      source_job: { id: JOB, title: 'Kitchen in Whitefield', status: 'closed' },
      consent_stage: stage,
      done_on_tatva: true,
    }),
  );
  await page.route(`**/api/v1/professionals/me/portfolio-projects/${PROJECT}`, async (r) => {
    sent = r.request().postDataJSON();
    await json(r, 409, {
      error: {
        code: 'INVALID_STATE',
        message: 'TEST',
        details: { rule: 'portfolio_consent_changed' },
        request_id: 'e2e',
      },
    });
  });
  await page.goto(`${PUBLIC}/account/portfolio-import`);
  await page.getByTestId(`imported-${PROJECT}`).click();
  await expect(page.getByTestId('import-publish')).toBeDisabled();
  await expect(page.getByText('You can publish once your client agrees.')).toBeVisible();
  stage = 'ready';
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByTestId(`imported-${PROJECT}`).click();
  await page.getByTestId('import-publish').click();
  await expect.poll(() => sent).toEqual({ status: 'published' });
  // The server decides last: a project changed after the agreement is refused in words.
  await expect(page.getByText(/You changed this project after your client agreed/)).toBeVisible();
});

test('import: while the switch is off the page says it is not open yet', async ({ page }) => {
  await page.route('**/api/v1/professionals/me/importable-jobs', (r) =>
    json(r, 404, { error: { code: 'NOT_FOUND', message: 'Not found', details: {} } }),
  );
  await page.goto(`${PUBLIC}/account/portfolio-import`);
  await expect(page.getByTestId('import-unavailable')).toBeVisible();
});

test('requests: the homeowner reads the request, agrees, then withdraws', async ({ page }) => {
  let status: 'pending' | 'granted' | 'revoked' = 'pending';
  const detail = () => ({
    id: REQ,
    status,
    professional_name: 'Test Professional',
    content: {
      title: 'Kitchen in Whitefield',
      room_type: null,
      year: 2026,
      locality: null,
      description: null,
      ai_edited: false,
      images: [],
    },
    agreement: { version: 'v-test', text: 'Server supplied agreement text for the test.' },
    can: {
      grant: status === 'pending',
      decline: status === 'pending',
      withdraw: status === 'granted',
    },
    requested_at: NOW,
    granted_at: null,
    declined_at: null,
    revoked_at: null,
    cancelled_at: null,
  });
  const sent: unknown[] = [];
  await page.route('**/api/v1/me/portfolio-consents', (r) =>
    json(r, 200, {
      data: [
        {
          id: REQ,
          status,
          professional_name: 'Test Professional',
          title: 'Kitchen in Whitefield',
          requested_at: NOW,
        },
      ],
    }),
  );
  await page.route(`**/api/v1/me/portfolio-consents/${REQ}`, (r) => json(r, 200, detail()));
  await page.route(`**/api/v1/me/portfolio-consents/${REQ}/decision`, async (r) => {
    const body = r.request().postDataJSON() as { decision: string };
    sent.push(body);
    status = body.decision === 'grant' ? 'granted' : 'revoked';
    await json(r, 200, detail());
  });
  await page.goto(`${PUBLIC}/account/portfolio-requests`);
  await page.getByTestId(`request-${REQ}`).click();
  // The agreement is exactly what the server sent, with its version sent back on the answer.
  await expect(page.getByTestId('request-agreement')).toHaveText(
    'Server supplied agreement text for the test.',
  );
  await expect(page.getByTestId('request-withdraw')).toHaveCount(0);
  await page.getByTestId('request-grant').click();
  await expect(page.getByTestId('request-withdraw')).toBeVisible();
  await page.getByTestId('request-withdraw').click();
  await expect(page.getByTestId('request-grant')).toHaveCount(0);
  expect(sent).toEqual([
    { decision: 'grant', wording_version: 'v-test' },
    { decision: 'withdraw', wording_version: 'v-test' },
  ]);
});
