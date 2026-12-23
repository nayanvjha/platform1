import { expect, type BrowserContext, type Page, test } from '@playwright/test';

/**
 * INT-08 FR-3 and FR-8 on the website, with stubbed data (TEST FIXTURES only, MEMBER_E2E=on): Home
 * continues at the Project or Job the member had open last, and a link to something that is gone
 * says so. The server's own rules (whose project, archived, deleted) are in the API's tests.
 */
const BASE = process.env.MEMBER_BASE ?? 'http://localhost:3000';
const NOW = '2026-12-22T09:30:00.000Z';
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const JOB = uid(300);
const GONE = uid(999);
const PROJECTS = [
  { id: uid(201), name: 'Our flat in Whitefield' },
  { id: uid(202), name: 'Beach house' },
  { id: uid(203), name: 'Studio on the terrace' },
];

type Opened = { kind: 'project' | 'job'; id: string };

/** The member API as the browser sees it; it keeps what was opened last, as the server does. */
async function stubApi(page: Page) {
  const writes: Opened[] = [];
  const state = { last: null as Opened | null };
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace('/api/v1', '');
    const ok = (body: unknown) => route.fulfill({ status: 200, json: body });
    if (path === '/me/last-project') {
      if (req.method() === 'PUT') {
        const body = req.postDataJSON() as Opened;
        writes.push(body);
        // The server refuses what is not the member's, and keeps the one before it.
        if (body.id !== JOB && !PROJECTS.some((p) => p.id === body.id))
          return route.fulfill({ status: 404, json: missing });
        state.last = body;
        return route.fulfill({ status: 204 });
      }
      const { last } = state;
      if (!last) return ok({ last: null });
      const project = last.kind === 'job' ? PROJECTS[0]! : PROJECTS.find((p) => p.id === last.id)!;
      return ok({
        last: {
          project_id: project.id,
          name: project.name,
          job_id: last.kind === 'job' ? last.id : null,
        },
      });
    }
    if (path === '/me/projects')
      return ok({
        data: PROJECTS.map((p) => ({
          ...p,
          role: 'owner',
          invite_id: null,
          cover_file_id: null,
          asset_count: 0,
          last_activity_at: NOW,
          owner_first_name: 'Asha',
        })),
      });
    if (path === '/me/home')
      return ok({
        face: 'homeowner',
        order: ['waiting', 'continue', 'projects'],
        continue: { status: 'ok', items: [] },
        projects: {
          status: 'ok',
          total: PROJECTS.length,
          items: PROJECTS.map((p) => ({
            ...p,
            role: 'owner',
            has_cover: false,
            asset_count: 0,
            last_activity_at: NOW,
            waiting_count: 0,
          })),
        },
        waiting: { status: 'ok', total: 0, items: [] },
        jobs: { status: 'off' },
        saved: { status: 'off' },
      });
    if (path === '/notifications')
      return ok({
        data: [
          {
            id: uid(800),
            event_code: 'NTF-01',
            event_group: 'messages',
            title: 'A quote for your kitchen',
            body: null,
            deep_link: null,
            entity_type: null,
            entity_id: null,
            read_at: null,
            created_at: NOW,
            stale: true,
          },
        ],
        next_cursor: null,
        unread_count: 1,
      });
    if (path === '/me/inbox-summary') return ok({ unread_messages: 0, unread_updates: 1 });
    if (path === '/auth/web/status') return ok({ enabled: true });
    return route.fulfill({ status: 404, json: missing });
  });
  return { writes, state };
}
const missing = { error: { code: 'NOT_FOUND', message: 'x', details: {}, request_id: 'e2e' } };

const signIn = (context: BrowserContext) =>
  context.addCookies(
    [
      ['__Host-tatva_member', 'e2e-home'],
      ['__Host-tatva_csrf', 'e2e-csrf'],
    ].map(([name, value]) => ({
      name: name!,
      value: value!,
      domain: new URL(BASE).hostname,
      path: '/',
      secure: true,
      sameSite: 'Lax' as const,
    })),
  );

const continueBlock = (page: Page) => page.getByRole('region', { name: 'Continue' });

test.describe('INT-08 returning member', () => {
  test.skip(process.env.MEMBER_E2E !== 'on', 'MEMBER_E2E=on only');
  test.beforeEach(({ context }) => signIn(context));

  test('Home continues at the project opened last, 10 of 10 times', async ({ page }) => {
    const { state, writes } = await stubApi(page);
    await page.goto(`${BASE}/home`);
    await expect(page.getByTestId('home-projects')).toBeVisible();
    await expect(continueBlock(page)).toHaveCount(0);
    for (let i = 0; i < 10; i++) {
      const project = PROJECTS[i % PROJECTS.length]!;
      await page.goto(`${BASE}/projects/${project.id}`);
      await expect(page.getByRole('heading', { level: 1, name: project.name })).toBeVisible();
      await expect.poll(() => state.last).toEqual({ kind: 'project', id: project.id });
      await page.goto(`${BASE}/home`);
      const link = continueBlock(page).getByRole('link');
      await expect(link).toHaveText(project.name);
      await link.click();
      await expect(page).toHaveURL(`${BASE}/projects/${project.id}`);
      await expect(page.getByRole('heading', { level: 1, name: project.name })).toBeVisible();
    }
    expect(writes.every((w) => w.kind === 'project')).toBe(true);
  });

  test('Home continues at the job opened last', async ({ page }) => {
    const { state } = await stubApi(page);
    await page.goto(`${BASE}/projects/${PROJECTS[0]!.id}/jobs/${JOB}`);
    await expect.poll(() => state.last).toEqual({ kind: 'job', id: JOB });
    await page.goto(`${BASE}/home`);
    await continueBlock(page).getByRole('link', { name: PROJECTS[0]!.name }).click();
    await expect(page).toHaveURL(`${BASE}/projects/${PROJECTS[0]!.id}/jobs/${JOB}`);
  });

  test('a link to a project that is gone says so, and Home keeps the one before it', async ({
    page,
  }) => {
    const { state, writes } = await stubApi(page);
    const crashes: string[] = [];
    page.on('pageerror', (e) => crashes.push(e.message));
    await page.goto(`${BASE}/projects/${PROJECTS[1]!.id}`);
    await expect.poll(() => state.last?.id).toBe(PROJECTS[1]!.id);
    for (let i = 0; i < 5; i++) {
      await page.goto(`${BASE}/projects/${GONE}`);
      await expect(
        page.getByRole('heading', { level: 1, name: 'This project is not available' }),
      ).toBeVisible();
      await expect.poll(() => writes.filter((w) => w.id === GONE).length).toBe(i + 1);
    }
    await page.getByRole('link', { name: 'All projects' }).click();
    await expect(page).toHaveURL(`${BASE}/projects`);
    await page.goto(`${BASE}/home`);
    await expect(continueBlock(page).getByRole('link')).toHaveText(PROJECTS[1]!.name);
    expect(crashes).toEqual([]);
  });

  test('an update about something that is gone says so', async ({ page }) => {
    await stubApi(page);
    await page.goto(`${BASE}/inbox?segment=updates`);
    const update = page.getByRole('listitem').filter({ hasText: 'A quote for your kitchen' });
    await expect(update).toContainText('This is no longer available.');
  });
});
