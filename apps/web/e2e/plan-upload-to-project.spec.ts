import { deflateSync } from 'node:zlib';
import { expect, type Page, type Route, test } from '@playwright/test';

// PS-06 (section 14): a signed-in homeowner opens "Upload a plan" from a project, uploads a PNG
// drawn by Tatva for this test, sees "Not scaled yet" and no size, and saves the plan into that
// project (`source: "upload"`), then sees "Project: <name>". Port 3011's API answers the stored
// switch `mvx_plan_upload_in_project` on; the account API is answered in the browser.
//   PLAN_STUDIO_E2E=on pnpm --filter @tatva/web exec playwright test --project=plan-upload-to-project
const ON = 'http://localhost:3011';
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
        plans: [],
      });
    if (path === '/plans' && method === 'POST') {
      const body = req.postDataJSON() as Record<string, unknown>;
      posts.push(body);
      scene = body.scene;
      return json(route, 201, {
        id: PLAN,
        title: 'TEST plan',
        current_version: 1,
        status: 'user_edited',
        errors: 0,
        warnings: 0,
        updated_at: NOW,
        project_id: PROJECT,
        scene,
        findings: [],
        ladder: [],
        my_role: 'owner',
      });
    }
    if (path === `/plans/${PLAN}` && method === 'PUT') {
      scene = (req.postDataJSON() as { scene: unknown }).scene;
      return json(route, 200, {
        id: PLAN,
        title: 'TEST plan',
        current_version: 2,
        status: 'user_edited',
        errors: 0,
        warnings: 0,
        updated_at: NOW,
        project_id: PROJECT,
        scene,
        findings: [],
        ladder: [],
        my_role: 'owner',
      });
    }
    if (path.startsWith(`/plans/${PLAN}/locks`)) return json(route, 200, { items: [] });
    if (path.startsWith('/app/features')) return route.continue();
    return json(route, 404, {
      error: { code: 'NOT_FOUND', message: 'x', details: {}, request_id: 'r' },
    });
  });
  return posts;
}

test.describe('Upload a plan into a project (PS-06)', () => {
  test('upload, "Not scaled yet", save to the hub project, "Project: <name>"', async ({ page }) => {
    test.setTimeout(120_000);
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
    await expect(page.getByTestId('upload-scale-line')).toHaveText(
      'Not scaled yet. Set the scale to see sizes.',
    );
    await expect(panel.getByRole('button', { name: 'Set the scale' })).toBeVisible();
    // The hub's project is the default choice.
    await expect(page.getByTestId('upload-project-select')).toHaveValue(PROJECT);
    await expect(panel).toContainText('Only people in your project can see this plan.');
    await page.getByTestId('upload-save-to-project').click();
    await expect.poll(() => posts.length, { timeout: 20_000 }).toBe(1);
    expect(posts[0]).toMatchObject({ project_id: PROJECT, source: 'upload' });
    await expect(panel).toHaveCount(0);
    const link = page.getByTestId('plan-project-link');
    await expect(link).toHaveText('Project: Flat 4B, Gurugram');
    await expect(link).toHaveAttribute('href', `/projects/${PROJECT}`);
  });
});
