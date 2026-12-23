import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { at } from '../plan-gates-helpers';
import { query } from './db';
import { PHONES, WEB, must, signInBrowser } from './helpers';

/**
 * W0.07 flow 5, export (DS-063, J-39): the signed-in browser asks for the drawing sheets of the
 * benchmark home and the real worker makes them. Decision recorded for the spec: the worker runs as
 * a process of the stack (stack.ts), not inline, so this is the job as deployed. The file is
 * checked in plan_exports and files, in the private bucket, and as the downloaded PDF.
 */
const BENCHMARK = JSON.parse(
  readFileSync(
    join(__dirname, '../../../../packages/design/src/plan/fixtures/benchmark-home.json'),
    'utf8',
  ),
) as { name: string };

const SCENE = BENCHMARK as unknown as {
  nodes: { id: string; x_mm: number; y_mm: number }[];
  walls: { id: string; a: string; b: string }[];
  openings: { wall_id: string; kind: string; offset_mm: number; width_mm: number }[];
};

interface Export {
  id: string;
  status: string;
  stage: string;
  url: string | null;
  file_name: string;
}

test('drawing sheets are made by the worker and download as a PDF', async ({ page }, info) => {
  test.skip(info.project.name !== 'real-api', 'desktop only');
  test.setTimeout(150_000);
  page.setDefaultTimeout(20_000);
  await signInBrowser(page, PHONES.export, 'Export Owner');
  const plan = await must<{ id: string }>(page, 201, 'POST', '/plans', { scene: BENCHMARK });
  const started = await must<Export>(page, 201, 'POST', `/plans/${plan.id}/exports/sheets`, {
    paper: 'A3',
    schedules: { doors: true, windows: true, furniture: true, materials: true },
  });
  // Two answers, on purpose: the real worker may already have picked the job up when the POST answers.
  expect(['queued', 'preparing']).toContain(started.status);
  expect(started.url).toBeNull();

  let ready: Export | null = null;
  await expect
    .poll(
      async () => {
        const e = await must<Export>(page, 200, 'GET', `/plans/${plan.id}/exports/${started.id}`);
        if (e.status === 'ready') ready = e;
        return e.status;
      },
      { timeout: 90_000, intervals: [1_000], message: 'J-39 finishes the export' },
    )
    .toBe('ready');
  expect(ready!.file_name).toBe(`${BENCHMARK.name}, drawing sheets v1 A3.pdf`);

  // Stored: the export row points at a plan_export file in the private bucket.
  const [row] = await query<{ storage_key: string; mime: string; purpose: string; size: string }>(
    `SELECT f.storage_key, f.mime, f.purpose::text AS purpose, f.size_bytes::text AS size
       FROM plan_exports p JOIN files f ON f.id = p.file_id WHERE p.id = $1`,
    [started.id],
  );
  expect(row).toMatchObject({
    storage_key: `exports/plans/${started.id}.pdf`,
    mime: 'application/pdf',
    purpose: 'plan_export',
  });
  const url = new URL(ready!.url!);
  expect(url.pathname).toContain('/tatva-test-private/');

  // The download is a non-empty PDF of the stored size.
  const res = await fetch(ready!.url!);
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toBe('application/pdf');
  const bytes = Buffer.from(await res.arrayBuffer());
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  expect(bytes.length).toBe(Number(row!.size));

  // PS-04: the worker's own file says which plan it was made from, and says so when the plan moves on.
  await test.step('the file names the plan it was made from', async () => {
    await openPlan(page, plan.id);
    const sheets = page.getByRole('dialog').getByTestId('sheets-card');
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await sheets.getByRole('button', { name: 'Make drawing sheets' }).click();
    await expect(sheets.getByText(/Matches the plan on screen/)).toBeVisible({ timeout: 90_000 });
    await shot(page, 'export-matches');
    await page.keyboard.press('Escape');

    // A door is taken out while saving does not get through, so the server still holds the earlier
    // plan, and the file it makes is of that one.
    const saves = `${WEB}/api/v1/plans/${plan.id}`;
    await page.route(saves, (r) => (r.request().method() === 'PUT' ? r.abort() : r.fallback()));
    const door = SCENE.openings.find((o) => o.kind === 'door')!;
    const wall = SCENE.walls.find((w) => w.id === door.wall_id)!;
    const [a, b] = [wall.a, wall.b].map((id) => SCENE.nodes.find((n) => n.id === id)!);
    const t =
      (door.offset_mm + door.width_mm / 2) / Math.hypot(b!.x_mm - a!.x_mm, b!.y_mm - a!.y_mm);
    const p = await at(page, a!.x_mm + (b!.x_mm - a!.x_mm) * t, a!.y_mm + (b!.y_mm - a!.y_mm) * t);
    await page.mouse.click(p.x, p.y);
    await page.keyboard.press('Delete');
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    await sheets.getByRole('button', { name: 'Make drawing sheets' }).click();
    await expect(sheets.getByText('Made from an earlier version 1.')).toBeVisible({
      timeout: 60_000,
    });
    await expect(sheets.getByText(/Matches the plan on screen/)).toHaveCount(0);
    await shot(page, 'export-earlier');
    await page.unroute(saves);
  });

  // PS-05: a plan with an error is not issued for construction; the same plan put right is.
  await test.step('a plan with an error is refused, and issued once it is put right', async () => {
    const used = new Set(SCENE.openings.map((o) => o.wall_id));
    const broken = { ...SCENE, walls: SCENE.walls.filter((w) => used.has(w.id)) };
    expect(broken.walls.length).toBeLessThan(SCENE.walls.length);
    const gated = await must<{ id: string }>(page, 201, 'POST', '/plans', { scene: broken });
    // A professional's review comes first; TEST DATA stands in for it. Saved versions are frozen, so
    // the lock is lifted for this one write, in this run's own temporary database only.
    const lock = (state: 'DISABLE' | 'ENABLE') =>
      query(`ALTER TABLE home_plan_versions ${state} TRIGGER home_plan_versions_frozen_trg`);
    const reviewed = async () => {
      await lock('DISABLE');
      await query(
        `UPDATE home_plan_versions SET status = 'professionally_reviewed' WHERE plan_id = $1`,
        [gated.id],
      );
      await lock('ENABLE');
    };
    await reviewed();
    const issue = async () => {
      await openPlan(page, gated.id);
      await page.getByRole('button', { name: 'Earlier versions of this design' }).click();
      await page.getByLabel('Purpose').selectOption('construction');
      await page.getByRole('button', { name: 'Issue drawings' }).click();
    };
    await issue();
    await expect(page.getByTestId('gate-refusal')).toContainText('Fix these first');
    await shot(page, 'gate-refused');
    const issued = () => query(`SELECT 1 FROM drawing_issues WHERE plan_id = $1`, [gated.id]);
    expect(await issued()).toHaveLength(0);

    await must(page, 200, 'PUT', `/plans/${gated.id}`, {
      base_version: 1,
      scene: BENCHMARK,
      kind: 'save',
    });
    await reviewed();
    await issue();
    await expect.poll(async () => (await issued()).length).toBe(1);
    await expect(page.getByTestId('gate-refusal')).toHaveCount(0);
    await shot(page, 'gate-issued');
  });
});

/** The studio in the signed-in browser, on a plan of the account. */
async function openPlan(page: Page, id: string) {
  // The first-sign-in "move your designs" question is not what this is about.
  await page.evaluate(async (key) => {
    const me = (await (await fetch('/api/v1/me')).json()) as { id: string };
    localStorage.setItem(key, JSON.stringify([me.id]));
  }, 'tatva.plans.move-asked.v1');
  await page.goto(`${WEB}/studio/plan?plan=${id}`, { waitUntil: 'load' });
  await page.locator('svg[role="application"]').waitFor({ timeout: 30_000 });
}

const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS_DIR)
    await page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}.png`, animations: 'disabled' });
};
