import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { PART_EXPORT_LABELS } from '@tatva/contracts';
import { ASSIST_COPY } from '../src/components/plan-studio/editor3d/part-assistant';
import {
  AHS_STAGING_PROJECTS,
  repoRootFrom,
  skipReason,
  stagingSettings,
  type FlagReadout,
  type Journey,
} from './ahs-staging-guard';
import { browserApi } from './real-api/helpers';

/**
 * AHS-P11.2: the staging walk, journeys W1 to W7 of the prompt (section 14), at desktop (1440),
 * tablet (768) and phone (390) widths. It runs against the staging edge host only and only with
 *
 *   AHS_STAGING_E2E=on AHS_STAGING_BASE_URL=https://edge-staging-32ac.up.railway.app \
 *   AHS_STAGING_OUT=<absolute folder outside the repository> OTP_TEST_CODE=<staging test code> \
 *   pnpm --filter @tatva/web exec playwright test e2e/ahs-staging.spec.ts --project=ahs-staging-desktop
 *
 * Without AHS_STAGING_E2E=on the playwright config does not list this file at all (the default
 * projects ignore it and the staging projects do not exist), so CI never runs it. The config also
 * refuses any other host, so production and tatvaenvironment.com cannot be reached from here.
 *
 * Two groups, by tag:
 *   @no-model  W1 add a modelled piece and preview it, W5 export with honest labels, W6 the 3D
 *              editor in simple and professional modes, W7 switch off. No Tatva AI call.
 *   @model     W2 ask Tatva AI for a change, see the computed diff, accept, undo; W3 turn a
 *              proposal down; W4 a check failure keeps the last valid version. Each calls live
 *              Tatva AI on staging (paid), so they skip unless AHS_ALLOW_MODEL_CALLS=1. Run only
 *              the free group with `--grep @no-model`, the paid group with `--grep @model`.
 *
 * Every journey reads `GET /api/v1/app/features` first and skips, saying why, when a switch it
 * needs reads off. Test numbers (9000000001 to 010, one per project) and the code come from the
 * environment and are never printed. Each journey makes its own account plan on staging (a one
 * room plan with one table, given a table part spec: the same two calls as scripts/ahs-load-setup.mjs).
 * Screenshots and a console and network record per journey go to AHS_STAGING_OUT. This spec fixes
 * nothing: a defect is a failed or skipped step, logged with its record file.
 *
 * Not on staging by design: the test hook `window.__plan3d` exists only when APP_ENV=test, so a
 * piece is selected the way a person does it (on the 2D plan, then "3D", or in the scene list).
 */
const REPO = repoRootFrom(process.cwd());
const ENABLED = process.env.AHS_STAGING_E2E === 'on';
const S = ENABLED ? stagingSettings(process.env, REPO) : null;
const SCENE = JSON.parse(
  readFileSync(path.join(REPO, 'scripts', 'ahs-staging-plan-scene.json'), 'utf8'),
) as unknown;
const MODE_KEY = 'tatva.plans.mode.v1';
const TABLE = 'table_1';
const TABLE_LINE = 'Table selected, 1200 by 600 by 750 millimetres';
/** Words from the web code (PartExportCard.tsx, copy.ts, ModeSwitch.tsx). The panel's name is Tatva AI. */
const WORDS = {
  exportButton: 'Export',
  exportCard: 'This piece (made on Tatva)',
  makeGlb: 'Make the GLB',
  stepName: 'STEP draft for CAD',
  advanced: 'Advanced editing',
  backToSimple: 'Back to simple view',
  assistOff: 'Tatva AI suggestions for pieces are not switched on here yet.',
  jobsOff: 'Detailed 3D previews of modelled pieces are not switched on.',
};

test.skip(!ENABLED, 'Staging walk: set AHS_STAGING_E2E=on (see the header of this file).');

interface WalkRecord {
  journey: string;
  project: string;
  width: number;
  outcome: string;
  notes: string[];
  console_errors: string[];
  page_errors: string[];
  failed_requests: string[];
  timings_ms: { [name: string]: number };
}

let flags: FlagReadout | null = null;
type Cookie = Parameters<ReturnType<Page['context']>['addCookies']>[0][number];
const signedIn = new Map<string, Cookie[]>();

const phoneFor = (project: string) => S!.phones[AHS_STAGING_PROJECTS.indexOf(project)]!;
const widthOf = (page: Page) => page.viewportSize()?.width ?? 0;

test.beforeAll(async ({ playwright }) => {
  if (!S) return;
  // The one public read of the switches, with no sign-in and no redirect followed.
  const api = await playwright.request.newContext();
  const res = await api.get(`${S.base}/api/v1/app/features`, { maxRedirects: 0 }).catch(() => null);
  const body = res && res.ok() ? ((await res.json()) as { flags?: FlagReadout }) : null;
  flags = body?.flags ?? null;
  await api.dispose();
});

/** Signs a browser context in once per project (3 codes per number per 15 minutes) and keeps the session. */
async function openSession(page: Page, project: string): Promise<void> {
  const known = signedIn.get(project);
  if (known) {
    await page.context().addCookies(known);
    await page.goto(`${S!.base}/healthz`);
    return;
  }
  expect(S!.code, 'OTP_TEST_CODE must be set in this shell').not.toBe('');
  const phone = phoneFor(project);
  await page.goto(`${S!.base}/healthz`);
  const step = async (m: string, p: string, body?: unknown) => {
    const r = await browserApi<{ error?: { code?: string } }>(page, m, p, body);
    return r;
  };
  const otp = await step('POST', '/auth/otp/request', { phone });
  expect(otp.status, `otp request: ${otp.body?.error?.code ?? ''}`).toBe(202);
  const ver = await step('POST', '/auth/web/verify', { phone, code: S!.code });
  expect(ver.status, `web verify: ${ver.body?.error?.code ?? ''}`).toBe(200);
  const me = await step('GET', '/me');
  const mine = me.body as unknown as {
    roles?: string[];
    consent?: { required?: boolean };
  };
  if (mine.consent?.required) {
    const notices = await step('GET', '/legal/notices/current');
    const list = (notices.body as unknown as { data: { id: string; purposes: string[] }[] }).data;
    const given = await step('POST', '/me/consents', {
      action: 'given',
      consents: list.map((n) => ({ notice_id: n.id, purposes: n.purposes })),
    });
    expect(given.status, 'consent').toBe(201);
  }
  if (!mine.roles?.includes('homeowner')) {
    const role = await step('PATCH', '/me/roles', { add: 'homeowner' });
    expect(role.status, 'homeowner role').toBe(200);
  }
  signedIn.set(project, await page.context().cookies());
}

/** Console errors, page errors and failed requests of one journey, written to the record on `finish`. */
function watch(page: Page, journey: Journey, project: string) {
  const rec: WalkRecord = {
    journey,
    project,
    width: widthOf(page),
    outcome: 'running',
    notes: [],
    console_errors: [],
    page_errors: [],
    failed_requests: [],
    timings_ms: {},
  };
  page.on('console', (m) => {
    if (m.type() === 'error') rec.console_errors.push(m.text().slice(0, 300));
  });
  page.on('pageerror', (e) => rec.page_errors.push(e.message.slice(0, 300)));
  page.on('response', (r) => {
    // Paths only: no query, no header, no body.
    if (r.status() >= 400) rec.failed_requests.push(`${r.status()} ${new URL(r.url()).pathname}`);
  });
  const dir = path.join(S!.out, project);
  mkdirSync(dir, { recursive: true });
  return {
    rec,
    shot: (name: string) => page.screenshot({ path: path.join(dir, `${journey}-${name}.png`) }),
    finish: (outcome: string) => {
      rec.outcome = outcome;
      writeFileSync(path.join(dir, `${journey}-record.json`), `${JSON.stringify(rec, null, 2)}\n`);
    },
  };
}

/** Skips the journey, saying why, and leaves a record of the skip. */
function skipIf(journey: Journey, project: string): void {
  const reason = skipReason(journey, flags, { modelCalls: !!S?.modelCalls });
  if (reason) {
    mkdirSync(path.join(S!.out, project), { recursive: true });
    writeFileSync(
      path.join(S!.out, project, `${journey}-record.json`),
      `${JSON.stringify({ journey, project, outcome: 'skipped', reason }, null, 2)}\n`,
    );
  }
  test.skip(!!reason, reason ?? '');
}

/** A new account plan: one room, one table, with a table part spec (a modelled piece). */
async function newPlan(page: Page, modelled: boolean): Promise<{ id: string; version: number }> {
  const made = await browserApi<{ id: string; current_version?: number; version?: number }>(
    page,
    'POST',
    '/plans',
    { scene: SCENE },
  );
  expect(made.status, 'create plan').toBe(201);
  let version = made.body.current_version ?? made.body.version ?? 1;
  if (modelled) {
    const applied = await browserApi<{ version?: number }>(
      page,
      'POST',
      `/plans/${made.body.id}/parts/apply`,
      {
        base_version: version,
        object_id: TABLE,
        commands: [
          {
            type: 'set_part_spec',
            furniture_id: TABLE,
            family: 'table',
            params: { overall_width: 1200, overall_depth: 600, table_height: 750 },
          },
        ],
      },
    );
    expect(applied.status, 'set the table part spec').toBe(200);
    version = applied.body.version ?? version + 1;
  }
  return { id: made.body.id, version };
}

/** The plan's saved version and the table's width, read from the API (what a person's plan holds). */
async function readPlan(page: Page, id: string) {
  const r = await browserApi<{
    current_version: number;
    scene?: { furniture?: { id: string; size: { width_mm: number }; part_spec?: unknown }[] };
  }>(page, 'GET', `/plans/${id}`);
  expect(r.status, 'read plan').toBe(200);
  const table = r.body.scene?.furniture?.find((f) => f.id === TABLE);
  return { version: r.body.current_version, width: table?.size.width_mm ?? null };
}

/**
 * Starts the detailed 3D preview of the table at a saved version (geometry only: no Tatva AI, no
 * model call) and polls until it ends, as the load harness does. Returns what the server said.
 */
async function buildPreview(page: Page, id: string, version: number) {
  const started = await browserApi<{ job_id?: string; status?: string; simplified?: boolean }>(
    page,
    'POST',
    `/plans/${id}/geometry-jobs`,
    { version, object_id: TABLE },
  );
  expect([200, 202], `start preview: ${started.status}`).toContain(started.status);
  const jobId = started.body.job_id;
  expect(jobId, 'a preview job id').toBeTruthy();
  let job = started.body;
  const t0 = Date.now();
  while (!['done', 'failed', 'cancelled'].includes(job.status ?? '') && Date.now() - t0 < 60_000) {
    await page.waitForTimeout(500);
    const r = await browserApi<typeof job>(page, 'GET', `/plans/${id}/geometry-jobs/${jobId}`);
    expect(r.status, 'poll preview').toBe(200);
    job = r.body;
  }
  return {
    status: job.status ?? 'unknown',
    simplified: job.simplified ?? null,
    ms: Date.now() - t0,
  };
}

/** Below 1024 the Tatva AI panel is a sheet; it closes with its own button (Escape would clear the pick). */
async function closeSheet(page: Page) {
  if (widthOf(page) >= 1024) return;
  await page
    .getByRole('dialog', { name: 'Tatva AI' })
    .getByRole('button', { name: 'Close' })
    .click();
}

/** Opens the plan from its address in Professional (or the stored mode), and reaches the 3D editor. */
async function open3d(page: Page, id: string, mode: 'advanced' | 'simple' = 'advanced') {
  await page.addInitScript(([k, v]) => window.localStorage.setItem(k, v), [
    MODE_KEY,
    mode,
  ] as const);
  await page.goto(`/studio/plan?plan=${id}`, { waitUntil: 'load' });
  const view = page.getByRole('group', { name: 'View' });
  if (!(await view.isVisible().catch(() => false))) {
    const adv = page.getByRole('button', { name: WORDS.advanced });
    if (await adv.isVisible().catch(() => false)) await adv.click();
  }
  const three = view.getByRole('button', { name: '3D', exact: true });
  await expect(three, 'the plan editor with a View group').toBeVisible({ timeout: 30_000 });
  return three;
}

/** Selects the table as a person does: on the 2D plan, then in 3D; falls back to the scene list. */
async function selectTable(page: Page, three: Locator) {
  const piece = page.locator('polygon[data-kind="furniture"][aria-label^="Table"]');
  await piece.first().click();
  await three.click();
  const shell = page.getByTestId('editor3d-shell');
  await expect(shell).toBeVisible({ timeout: 30_000 });
  const line = shell.getByTestId('editor3d-selection').first();
  const shown = await line.textContent({ timeout: 5_000 }).catch(() => '');
  if (!shown?.includes('Table selected')) {
    const row = shell.getByTestId('scene-tree').locator(`[data-key="furniture:${TABLE}"]`);
    if (await row.isVisible().catch(() => false)) {
      await row.focus();
      await page.keyboard.press('Enter');
    }
  }
  await expect(line).toHaveText(TABLE_LINE);
  return { shell, line };
}

/** The Tatva AI panel at this width: the column (1440), the dock tab (1024 to 1280) or the sheet (below 1024). */
async function openAssistant(page: Page, shell: Locator) {
  const w = widthOf(page);
  if (w < 1024)
    await shell.getByRole('button', { name: 'Ask Tatva AI', exact: true }).first().click();
  else if (w < 1281) await shell.getByRole('tab', { name: 'Tatva AI' }).click();
  const panel = page.getByTestId('assist3d');
  await expect(panel).toBeVisible();
  await expect(panel.getByTestId('assist3d-piece')).toHaveText('For: Table');
  return panel;
}

const ask = async (panel: Locator, words: string) => {
  await panel.getByRole('textbox', { name: ASSIST_COPY.label }).fill(words);
  await panel.getByRole('button', { name: ASSIST_COPY.send }).click();
};

/** Every number in a string, as digits only (1,500 and 1500 are the same number). */
const numbersIn = (s: string) =>
  (s.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => n.replace(/,/g, ''));

test.describe('AHS staging walk', () => {
  test.beforeEach(() => {
    test.setTimeout(240_000);
  });

  test('W1 add a modelled piece and preview it @no-model', async ({ page }) => {
    const project = test.info().project.name;
    skipIf('W1', project);
    const w = watch(page, 'W1', project);
    await openSession(page, project);
    const { id, version } = await newPlan(page, true);
    const preview = await buildPreview(page, id, version);
    w.rec.notes.push(`preview job: ${JSON.stringify(preview)}`);
    w.rec.timings_ms.preview_job = preview.ms;
    expect(preview.status, 'the detailed 3D preview ends done').toBe('done');
    const three = await open3d(page, id);
    const pieces2d = page.locator('polygon[data-kind="furniture"]');
    await expect(pieces2d).toHaveCount(1);
    const { shell } = await selectTable(page, three);
    await w.shot('1-modelled-table-in-3d');
    await expect(page.locator('[data-testid="view3d"] canvas')).toBeVisible();

    // Add a piece from the library with the keyboard: the made to size desk where Professional
    // shows (1024 and up), the generic study table below that.
    await page.keyboard.press('Shift+A');
    const lib = page.getByTestId('furniture-library');
    await expect(lib).toBeVisible();
    const pro = widthOf(page) >= 1024;
    const item = pro
      ? lib.getByTestId('library-family-desk')
      : lib.getByTestId('furniture-item-study_table');
    await item.focus();
    await page.keyboard.press('Enter');
    await expect(lib.getByRole('status')).toContainText(
      pro ? 'Added Desk, made to size.' : 'Added Study table.',
    );
    await w.shot('2-piece-added');
    await page.keyboard.press('Escape');
    await expect(lib).toBeHidden();
    if (pro) {
      const tree = page.getByRole('tree', { name: 'Scene' });
      if (!(await tree.isVisible()))
        await shell.getByRole('button', { name: 'Scene', exact: true }).click();
      await expect(tree.locator('[data-key^="furniture:"]')).toHaveCount(2);
      // The Jobs tab lists the detailed 3D previews the server has built for this plan; none is
      // started by this walk, so this records what a person sees, with no pass or fail on it.
      await shell.getByRole('tab', { name: 'Jobs' }).click();
      w.rec.notes.push(
        `Jobs tab: ${(await shell.getByTestId('editor3d-jobs-panel').innerText()).replace(/\s+/g, ' ').slice(0, 200)}`,
      );
      await w.shot('3-scene-and-jobs');
    }
    await shell.getByRole('button', { name: 'Back to plan' }).first().click();
    await expect(shell).toBeHidden();
    await expect(pieces2d).toHaveCount(2);
    await w.shot('4-in-2d');
    w.finish('done');
    expect(w.rec.page_errors).toEqual([]);
  });

  test('W2 ask Tatva AI to change a dimension, see the diff, accept, undo @model', async ({
    page,
  }) => {
    const project = test.info().project.name;
    skipIf('W2', project);
    const w = watch(page, 'W2', project);
    await openSession(page, project);
    const { id, version } = await newPlan(page, true);
    const three = await open3d(page, id);
    const { shell, line } = await selectTable(page, three);
    const panel = await openAssistant(page, shell);

    const proposed = page.waitForResponse(
      (r) => r.url().includes(`/plans/${id}/parts/proposals`) && r.request().method() === 'POST',
    );
    const t0 = Date.now();
    await ask(panel, 'Make the table 1500 mm wide');
    const answer = await proposed;
    const proposal = panel.getByTestId('assist3d-proposal');
    await expect(proposal).toBeVisible({ timeout: 60_000 });
    w.rec.timings_ms.message_to_preview = Date.now() - t0; // doc 30 budget p50 8 s, p95 20 s (estimates)
    expect(answer.status(), 'proposal answer').toBe(200);

    // Rule 9: no number from a model reaches a person. Every number on screen is in the change
    // lines the web computed from the command, and each of those is a number the API sent (or 1200 from the plan).
    const lines = await proposal.getByTestId('assist3d-lines').innerText();
    expect(lines).toMatch(/1200 mm to 1500 mm/);
    const sent = JSON.stringify(await answer.json());
    for (const n of numbersIn(lines))
      expect([...numbersIn(sent), '1200'], `number ${n} in the change lines`).toContain(n);
    await expect(proposal.getByTestId('assist3d-checks')).toHaveText(
      new RegExp(`${ASSIST_COPY.checkPass}|${ASSIST_COPY.checkIncomplete.slice(0, 20)}`),
    );
    await expect(shell.getByTestId('assist3d-hud')).toHaveText(ASSIST_COPY.previewNote);
    // Nothing is saved before Accept: the plan still has its version and its 1200 wide table.
    expect(await readPlan(page, id)).toEqual({ version, width: 1200 });
    await expect(line).toHaveText(TABLE_LINE);
    await w.shot('1-proposal-and-preview');

    await proposal.getByRole('button', { name: ASSIST_COPY.accept }).click();
    await expect(panel.getByTestId('assist3d-done')).toContainText('Change accepted');
    await expect(page.getByTestId('undo-toast')).toContainText('Changed: Table');
    await closeSheet(page);
    await expect(line).toHaveText(/Table selected, 1500 by 600 by 750 millimetres/);
    await w.shot('2-accepted');

    await shell.getByRole('heading', { name: 'Details' }).first().click();
    await page.keyboard.press('ControlOrMeta+z');
    await expect(line).toHaveText(TABLE_LINE);
    await expect.poll(async () => (await readPlan(page, id)).width, { timeout: 30_000 }).toBe(1200);
    await w.shot('3-undone');
    w.finish('done');
    expect(w.rec.page_errors).toEqual([]);
  });

  test('W3 a turned down proposal leaves the plan unchanged @model', async ({ page }) => {
    const project = test.info().project.name;
    skipIf('W3', project);
    const w = watch(page, 'W3', project);
    await openSession(page, project);
    const { id, version } = await newPlan(page, true);
    const three = await open3d(page, id);
    const { shell, line } = await selectTable(page, three);
    const panel = await openAssistant(page, shell);
    await ask(panel, 'Make the table 1400 mm wide');
    const proposal = panel.getByTestId('assist3d-proposal');
    await expect(proposal).toBeVisible({ timeout: 60_000 });
    await w.shot('1-proposal');
    await proposal.getByRole('button', { name: ASSIST_COPY.reject }).click();
    await expect(panel.getByTestId('assist3d-done')).toHaveText(ASSIST_COPY.rejected);
    await expect(shell.getByTestId('assist3d-hud')).toHaveCount(0);
    await expect(line).toHaveText(TABLE_LINE);
    expect(await readPlan(page, id)).toEqual({ version, width: 1200 });
    await w.shot('2-turned-down');
    w.finish('done');
    expect(w.rec.page_errors).toEqual([]);
  });

  test('W4 a failed check keeps the last valid version @model', async ({ page }) => {
    const project = test.info().project.name;
    skipIf('W4', project);
    const w = watch(page, 'W4', project);
    await openSession(page, project);
    const { id, version } = await newPlan(page, true);
    const three = await open3d(page, id);
    const { shell, line } = await selectTable(page, three);
    const panel = await openAssistant(page, shell);
    // 9000 mm is past the table family's 3000 mm limit, so the checks should refuse it. What
    // Tatva AI says is its own business; what must hold is below.
    await ask(panel, 'Make the table 9000 mm wide');
    await expect(panel).toHaveAttribute('data-state', /question|error|proposal|route/, {
      timeout: 60_000,
    });
    const state = await panel.getAttribute('data-state');
    w.rec.notes.push(`panel state after the failing ask: ${state}`);
    if (state === 'question')
      w.rec.notes.push(
        `findings shown: ${(await panel.innerText()).replace(/\s+/g, ' ').slice(0, 300)}`,
      );
    if (state === 'proposal') {
      // A proposal the checks fail must say so and must not be acceptable as a pass.
      const checks = await panel.getByTestId('assist3d-checks').innerText();
      w.rec.notes.push(`checks line: ${checks}`);
      expect(checks, 'a 9000 mm table must not read as passed').not.toContain(
        ASSIST_COPY.checkPass,
      );
    }
    await w.shot('1-after-failing-ask');
    // The last valid version: same version number, same width, same selection line.
    await expect(line).toHaveText(TABLE_LINE);
    expect(await readPlan(page, id)).toEqual({ version, width: 1200 });
    await w.shot('2-plan-unchanged');
    w.finish(`done (state ${state})`);
    expect(w.rec.page_errors).toEqual([]);
  });

  test('W5 export with honest labels @no-model', async ({ page }) => {
    const project = test.info().project.name;
    skipIf('W5', project);
    const w = watch(page, 'W5', project);
    // The labels in the agreed words (prompt section 14); the contract holds them, the card shows them.
    expect(PART_EXPORT_LABELS.part_glb).toBe('Geometry preview, not manufacturing-ready');
    expect(PART_EXPORT_LABELS.step_draft).toBe('Draft solid, not engineering-approved');
    await openSession(page, project);
    const { id, version } = await newPlan(page, true);
    const preview = await buildPreview(page, id, version);
    w.rec.notes.push(`preview job: ${JSON.stringify(preview)}`);
    expect(preview.status, 'the export needs a finished preview').toBe('done');
    const three = await open3d(page, id);
    const { shell } = await selectTable(page, three);
    const exportButton = shell.getByRole('button', { name: WORDS.exportButton }).first();
    if (!(await exportButton.isVisible().catch(() => false))) {
      w.finish('skipped: no Export button at this width');
      test.skip(true, 'The 3D editor shows no Export button at this width.');
    }
    await exportButton.click();
    const card = page.getByTestId('part-export-card');
    await expect(card).toBeVisible();
    await expect(card).toContainText(WORDS.exportCard);
    await expect(card.getByTestId('part-export-label-part_glb')).toHaveText(
      `(${PART_EXPORT_LABELS.part_glb})`,
    );
    // D-AHS-02: the STEP draft is built but not offered, so its label is not on screen.
    await expect(card.getByTestId('part-export-label-step_draft')).toHaveCount(0);
    await expect(page.getByText(PART_EXPORT_LABELS.step_draft)).toHaveCount(0);
    await expect(card.getByText(WORDS.stepName)).toHaveCount(0);
    await w.shot('1-export-card');
    await card.getByRole('button', { name: WORDS.makeGlb }).click();
    const done = card.getByRole('link', { name: /^Download \(/ });
    const again = card.getByRole('button', { name: WORDS.makeGlb });
    const status = card.getByRole('status');
    // The status line also holds the working words, so wait for the file, or for the Make button
    // to come back with a refusal in the status line (the button is hidden while it works).
    await expect
      .poll(
        async () => {
          if (await done.isVisible()) return 'ready';
          if (
            (await again.isVisible()) &&
            /not ready|Another piece|did not pass|could not be made|not offered|not switched on|cannot export/i.test(
              await status.innerText(),
            )
          )
            return 'refused';
          return 'waiting';
        },
        { timeout: 90_000, intervals: [500, 1_000, 2_000] },
      )
      .not.toBe('waiting');
    if (await done.isVisible()) {
      await expect(done).toHaveText(`Download (${PART_EXPORT_LABELS.part_glb})`);
      w.rec.notes.push('GLB made; the download link carries the honest label.');
    } else {
      w.rec.notes.push(
        `No file; the card said: ${(await status.innerText()).replace(/\s+/g, ' ').slice(0, 200)}`,
      );
      expect(false, 'the GLB export was refused after a finished preview (see the note)').toBe(
        true,
      );
    }
    await w.shot('2-after-make');
    w.finish('done');
    expect(w.rec.page_errors).toEqual([]);
  });

  test('W6 the 3D editor in simple and professional modes @no-model', async ({ page }) => {
    const project = test.info().project.name;
    skipIf('W6', project);
    const w = watch(page, 'W6', project);
    await openSession(page, project);
    const { id } = await newPlan(page, false);
    const three = await open3d(page, id, 'simple');
    await three.click();
    const shell = page.getByTestId('editor3d-shell');
    await expect(shell).toBeVisible({ timeout: 30_000 });
    const pro = widthOf(page) >= 1024;
    await expect(shell).toHaveAttribute('data-panels', 'simple');
    // Simple keeps History and checks only: no modelling operations, no detailed previews.
    await expect(shell.getByRole('tab', { name: 'History' })).toBeVisible();
    await expect(shell.getByRole('tab', { name: 'Operations' })).toHaveCount(0);
    await expect(shell.getByRole('tab', { name: 'Jobs' })).toHaveCount(0);
    await w.shot('1-simple');
    const sw = shell.getByTestId('plan-mode-switch');
    if (!pro) {
      // Below 1024 the editor is the simple view only and has no switch.
      await expect(sw).toHaveCount(0);
      w.finish('done (simple only at this width)');
      return;
    }
    if (!(await sw.isVisible().catch(() => false))) {
      w.finish('skipped: the mode switch is off on this server');
      test.skip(true, 'No Simple and Professional switch on this server (PLAN_STUDIO_SIMPLE off).');
    }
    await expect(sw).toHaveText(WORDS.advanced);
    await sw.click();
    await expect(shell).toHaveAttribute('data-panels', 'advanced');
    await expect(shell.getByRole('tab', { name: 'Operations' })).toBeVisible();
    await expect(shell.getByRole('tab', { name: 'Jobs' })).toBeVisible();
    await expect(shell.getByRole('tab', { name: 'Validation' })).toBeVisible();
    await w.shot('2-professional');
    await expect(sw).toHaveText(WORDS.backToSimple);
    await sw.click();
    await expect(shell).toHaveAttribute('data-panels', 'simple');
    await w.shot('3-back-to-simple');
    w.finish('done');
    expect(w.rec.page_errors).toEqual([]);
  });

  test('W7 switch off: screens and routes gone @no-model', async ({ page }) => {
    const project = test.info().project.name;
    skipIf('W7', project);
    const w = watch(page, 'W7', project);
    await openSession(page, project);
    const { id } = await newPlan(page, false);
    const partOff = (flags?.part_model?.state ?? 'off') !== 'on';
    const editorOff = (flags?.editor_3d?.state ?? 'off') !== 'on';
    // Routes: with part_model off the three part routes answer 404, as if they did not exist.
    if (partOff)
      for (const [method, p, body] of [
        ['GET', `/plans/${id}/geometry-jobs`, undefined],
        ['POST', `/plans/${id}/geometry-jobs`, { version: 1, object_id: TABLE }],
        [
          'POST',
          `/plans/${id}/parts/proposals`,
          { base_version: 1, object_id: TABLE, message: 'x' },
        ],
      ] as const) {
        const r = await browserApi(page, method, p, body);
        expect(r.status, `${method} ${p}`).toBe(404);
      }
    else w.rec.notes.push('part_model reads on: the three part routes were not checked.');
    // Screens.
    const three = await open3d(page, id);
    if (editorOff) {
      await three.click();
      await expect(page.getByTestId('editor3d-shell')).toHaveCount(0);
      w.rec.notes.push('editor_3d reads off: there is no 3D editor shell.');
    } else if (partOff) {
      const { shell } = await selectTable(page, three);
      const panel = shell.getByTestId('assist3d');
      if (await panel.isVisible().catch(() => false))
        await expect(panel).toContainText(WORDS.assistOff);
      else w.rec.notes.push('The Tatva AI panel is not shown at this width.');
      if (widthOf(page) >= 1024) {
        await shell.getByRole('tab', { name: 'Jobs' }).click();
        await expect(shell.getByTestId('editor3d-jobs-panel')).toContainText(WORDS.jobsOff);
      }
      const exportButton = shell.getByRole('button', { name: WORDS.exportButton }).first();
      if (await exportButton.isVisible().catch(() => false)) await exportButton.click();
      await expect(page.getByTestId('part-export-card')).toHaveCount(0);
    }
    await w.shot('1-switched-off');
    w.finish('done');
    expect(w.rec.page_errors).toEqual([]);
  });
});
