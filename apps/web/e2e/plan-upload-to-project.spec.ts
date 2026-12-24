import { deflateSync } from 'node:zlib';
import { expect, type Page, type Route, test } from '@playwright/test';

// PS-06 (section 14): a signed-in homeowner uploads a PNG drawn by Tatva for this test, sees "Not
// scaled yet", sets the scale with a typed length, draws a wall, saves the plan into their project,
// opens it again from the project hub, and switches 2D to 3D and back with the wall still selected.
// Port 3012's API answers the switches on; the account API is answered in the browser.
//   PLAN_STUDIO_E2E=on PLAN_UPLOAD_E2E=on pnpm --filter @tatva/web exec playwright test \
//     --project=plan-upload-to-project
const ON = 'http://localhost:3012';
const USER = '22222222-2222-4222-8222-222222222222';
const PROJECT = '33333333-3333-4333-8333-333333333333';
const PLAN = '44444444-4444-4444-8444-444444444444';
const NOW = '2026-12-19T10:00:00.000Z';

/** A plain PNG (white with a black rectangle outline), made here: no file from anywhere else. */
function testPng(w = 400, h = 300): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Buffer) => {
    let c = 0xffffffff;
    for (const x of b) c = crcTable[(c ^ x) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 0; // greyscale
  const rows: Buffer[] = [];
  for (let y = 0; y < h; y++) {
    const row = Buffer.alloc(w + 1, 255);
    row[0] = 0;
    for (let x = 0; x < w; x++) {
      const edge =
        (y >= 40 && y <= 44) ||
        (y >= 256 && y <= 260) ||
        (x >= 40 && x <= 44) ||
        (x >= 356 && x <= 360);
      const inside = x >= 40 && x <= 360 && y >= 40 && y <= 260;
      if (edge && inside) row[x + 1] = 0;
    }
    rows.push(row);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const me = {
  id: USER,
  name: 'Test Homeowner',
  phone_last2: '10',
  email: null,
  email_verified: false,
  email_pending: false,
  locale: 'en-IN',
  roles: ['homeowner'],
  active_role: 'homeowner',
  status: 'active',
  push_quiet_hours: false,
  contact_warning_seen: false,
  consent: { required: false, reason: null, notice_ids: [] },
  onboarding: {
    name_done: true,
    role_done: true,
    homeowner_done: true,
    professional_step: null,
    professional_done: null,
  },
  suspension: null,
  deletion: null,
  professional: null,
  created_at: NOW,
};

async function stubAccount(page: Page) {
  const posts: Record<string, unknown>[] = [];
  const json = (route: Route, status: number, body: unknown) =>
    route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  let scene: unknown = null;
  const summary = () => ({
    id: PLAN,
    title: 'TEST plan',
    current_version: 1,
    status: 'user_edited',
    errors: 0,
    warnings: 0,
    updated_at: NOW,
    project_id: PROJECT,
  });
  const detail = () => ({ ...summary(), scene, findings: [], ladder: [], my_role: 'owner' });
  await page.route('**/api/v1/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace('/api/v1', '');
    const method = req.method();
    if (path === '/auth/web/status') return json(route, 200, { enabled: true });
    if (path === '/me') return json(route, 200, me);
    if (path === '/home-projects' && method === 'GET')
      return json(route, 200, {
        items: [
          {
            id: PROJECT,
            name: 'Flat 4B, Gurugram',
            archived: false,
            plan_count: 0,
            updated_at: NOW,
            cover: null,
          },
        ],
        next_cursor: null,
      });
    if (path === `/home-projects/${PROJECT}` && method === 'GET')
      return json(route, 200, {
        id: PROJECT,
        name: 'Flat 4B, Gurugram',
        archived: false,
        plan_count: 1,
        updated_at: NOW,
        cover: null,
        brief: null,
        requirements: null,
        design: null,
        plans: scene
          ? [{ ...summary(), based_on_plan_id: null, plan_label: 'Level 3: Measured layout' }]
          : [],
      });
    if (path === '/me/projects')
      return json(route, 200, {
        data: [
          {
            id: PROJECT,
            name: 'Flat 4B, Gurugram',
            role: 'owner',
            invite_id: null,
            cover_file_id: null,
            asset_count: 0,
            last_activity_at: NOW,
            owner_first_name: 'Test',
          },
        ],
      });
    if (path === '/plans' && method === 'POST') {
      const body = req.postDataJSON() as Record<string, unknown>;
      posts.push(body);
      scene = body.scene;
      return json(route, 201, detail());
    }
    if (path === `/plans/${PLAN}` && method === 'PUT') {
      scene = (req.postDataJSON() as { scene: unknown }).scene;
      return json(route, 200, detail());
    }
    if (path === `/plans/${PLAN}` && method === 'GET') return json(route, 200, detail());
    if (path.startsWith(`/plans/${PLAN}/locks`)) return json(route, 200, { items: [] });
    if (path.startsWith('/app/features')) return route.continue();
    return json(route, 404, {
      error: { code: 'NOT_FOUND', message: 'x', details: {}, request_id: 'r' },
    });
  });
  return posts;
}

test.describe('Upload a plan into a project (PS-06)', () => {
  test('upload, set the scale, save, open from the hub, 2D to 3D keeps the selection, floor, pan and zoom', async ({
    page,
    context,
  }) => {
    test.setTimeout(180_000);
    await context.addCookies([
      {
        name: '__Host-tatva_member',
        value: 'e2e-ps06',
        domain: 'localhost',
        path: '/',
        secure: true,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    const posts = await stubAccount(page);
    await page.goto(`${ON}/studio/plan?upload=1&project=${PROJECT}`, { waitUntil: 'load' });
    const dialog = page.getByRole('dialog', { name: 'Upload a floor plan' });
    await expect(dialog).toBeVisible({ timeout: 60_000 });
    await dialog.getByLabel('Plan file').setInputFiles({
      name: 'TEST-plan.png',
      mimeType: 'image/png',
      buffer: testPng(),
    });
    const panel = page.getByTestId('upload-to-project');
    await expect(panel).toBeVisible({ timeout: 30_000 });
    const scaleLine = page.getByTestId('upload-scale-line');
    await expect(scaleLine).toHaveText('Not scaled yet. Set the scale to see sizes.');
    // The hub's project is the default choice.
    await expect(page.getByTestId('upload-project-select')).toHaveValue(PROJECT);
    await expect(panel).toContainText('Only people in your project can see this plan.');

    // Calibrate: two points on the canvas and the length between them, as typed.
    await panel.getByRole('button', { name: 'Set the scale' }).click();
    const canvas = page.locator('svg[role="application"]');
    const point = async (dx: number, dy: number) => {
      await canvas.scrollIntoViewIfNeeded();
      const box = (await canvas.boundingBox())!;
      return { x: box.x + box.width / 2 + dx, y: box.y + box.height / 2 + dy };
    };
    const tap = async (dx: number, dy: number) => {
      const p = await point(dx, dy);
      await page.mouse.click(p.x, p.y);
    };
    await tap(-120, -60);
    await tap(120, -60);
    const scale = page.getByRole('dialog', { name: 'Set the scale' });
    await scale.getByLabel('Real length').fill('3 m');
    await scale.getByRole('button', { name: 'Set scale' }).click();
    await expect(scaleLine).toHaveText('Scale set from a length you typed.');

    // One wall (calibrating hands over to the Wall tool), so there is something to select.
    await tap(-120, 40);
    await tap(120, 40);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    await page.getByTestId('upload-save-to-project').click();
    await expect.poll(() => posts.length, { timeout: 20_000 }).toBe(1);
    expect(posts[0]).toMatchObject({ project_id: PROJECT, source: 'upload' });
    expect((posts[0]!.scene as { walls: unknown[] }).walls).toHaveLength(1);
    await expect(panel).toHaveCount(0);

    // Back to the project, and open the plan from its card.
    const link = page.getByTestId('plan-project-link');
    await expect(link).toHaveText('Project: Flat 4B, Gurugram');
    await link.click();
    const card = page.getByTestId('project-plans');
    await expect(card).toContainText('Level 3: Measured layout', { timeout: 30_000 });
    await card.getByRole('link', { name: 'Open plan: TEST plan' }).click();
    await expect(canvas).toBeVisible({ timeout: 60_000 });

    // Select the wall, then 2D to 3D and back: the same thing is still selected.
    const inspector = page.getByRole('complementary', { name: 'Inspector' });
    const wall = inspector.getByRole('heading', { name: 'Wall', exact: true });
    await expect(wall).toHaveCount(0);
    // PS-06 AC-6: a floor that is not the first, so "the same level" can be told apart.
    await page.getByRole('button', { name: 'Add floor', exact: true }).click();
    const addFloor = page.getByRole('dialog', { name: 'Add a floor' });
    await addFloor.getByLabel('Start with').selectOption('all');
    await addFloor.getByRole('button', { name: 'Add floor', exact: true }).click();
    const floors = page.getByRole('group', { name: 'Floors' }).getByRole('button');
    await expect(floors).toHaveCount(2);
    const floor = floors.and(page.locator('[aria-pressed="true"]'));
    const floorName = await floor.innerText();
    await expect(floors.last()).not.toHaveText(floorName);
    await tap(0, 40);
    await expect(wall).toBeVisible();
    // Zoom at the wall and drag the drawing aside, so a fitted view would differ.
    const fitted = await canvas.getAttribute('viewBox');
    const at = await point(0, 40);
    await page.mouse.move(at.x, at.y);
    await page.mouse.wheel(0, -240);
    await expect(canvas).not.toHaveAttribute('viewBox', fitted!);
    const zoomed = await canvas.getAttribute('viewBox');
    await page.keyboard.down('Space');
    await page.mouse.down();
    await page.mouse.move(at.x + 90, at.y + 50, { steps: 5 });
    await page.mouse.up();
    await page.keyboard.up('Space');
    await expect(canvas).not.toHaveAttribute('viewBox', zoomed!);
    const left = await canvas.getAttribute('viewBox');
    await expect(wall).toBeVisible();
    await page
      .getByRole('group', { name: 'View' })
      .getByRole('button', { name: '3D', exact: true })
      .click();
    const shell = page.getByTestId('editor3d-shell');
    await expect(shell).toBeVisible({ timeout: 30_000 });
    await shell.getByRole('button', { name: 'Back to plan' }).first().click();
    await expect(shell).toBeHidden();
    await expect(wall).toBeVisible();
    await expect(floor).toHaveText(floorName);
    await expect(canvas).toHaveAttribute('viewBox', left!);
  });
});
