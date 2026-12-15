import { mkdirSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';

// AHS-P08.2: the page the phone app shows in a WebView for a plan's 3D tab, on a Pixel 7 viewport
// with touch. A stand-in for `window.ReactNativeWebView` records what the page answers; the test
// sends the furnished benchmark home the way the app does (a `message` event on `document`, as
// Android's WebView does). Port 3011's API answers `phone_3d` on; port 3000's does not, so the page
// is a 404 there. Run with the plan specs on:
//   PLAN_STUDIO_E2E=on pnpm --filter @tatva/web exec playwright test --project=plan-phone-3d
const ON = 'http://localhost:3011';
const OFF = 'http://localhost:3000';
const PATH = '/studio/plan/phone-3d';
const SHOTS =
  process.env.PLAN_PHONE_3D_OUT ??
  '../../../TATVA-AI-HOUSES-SCULTA-RESEARCH/BENCHMARK-OUTPUTS/AHS-P08.2';

interface Cam {
  yaw: number;
  pitch: number;
  dist: number;
}

async function asWebView(page: Page) {
  await page.addInitScript(() => {
    const out: string[] = [];
    (window as unknown as { __out: string[] }).__out = out;
    (window as unknown as { ReactNativeWebView: unknown }).ReactNativeWebView = {
      postMessage: (s: string) => out.push(s),
    };
  });
}

const said = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __out: string[] }).__out.map(
      (s) => JSON.parse(s) as { type: string; ms?: number },
    ),
  );

const send = (page: Page, msg: unknown) =>
  page.evaluate((data) => {
    document.dispatchEvent(new MessageEvent('message', { data }));
  }, JSON.stringify(msg));

const camera = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __plan3d: { view: (n: string) => { camera: () => Cam } } }).__plan3d
      .view('phone')
      .camera(),
  );

test.describe('phone 3D viewer page (AHS-P08.2)', () => {
  // Software WebGL on a CI runner draws slowly; the first frame alone can take several seconds.
  test.setTimeout(180_000);
  test('is a 404 while phone_3d is off', async ({ page }) => {
    const res = await page.goto(`${OFF}${PATH}`);
    expect(res?.status()).toBe(404);
  });

  test('outside the app it only says where it opens', async ({ page }) => {
    await page.goto(`${ON}${PATH}`);
    await expect(page.getByText('This page opens inside the Tatva app.')).toBeVisible();
  });

  test('draws the plan the app sends, orbits and pinches by touch, asks nothing of the network', async ({
    page,
  }) => {
    const design = await import('@tatva/design');
    const plan = design.BENCHMARK_HOME;
    const requests: { url: string; auth: boolean }[] = [];
    page.on('request', (r) =>
      requests.push({ url: r.url(), auth: 'authorization' in r.headers() }),
    );
    await asWebView(page);
    await page.goto(`${ON}${PATH}`);
    await expect.poll(async () => (await said(page)).map((m) => m.type)).toContain('listening');
    await expect(page.getByRole('status')).toHaveText('Getting the model');

    // A message meant for the page that it cannot read is answered, not drawn.
    await send(page, { v: 1, type: 'show', scene: { nope: 1 }, level_id: 'x' });
    await expect.poll(async () => (await said(page)).map((m) => m.type)).toContain('failed');

    const level = plan.levels[0]!.id;
    const t0 = Date.now();
    await send(page, { v: 1, type: 'show', scene: plan, level_id: level });
    await expect
      .poll(async () => (await said(page)).find((m) => m.type === 'drawn'), { timeout: 20_000 })
      .toBeTruthy();
    const drawn = (await said(page)).find((m) => m.type === 'drawn')!;
    expect(drawn.ms).toBeGreaterThanOrEqual(0);
    const canvas = page.locator('[data-testid="phone-3d"] canvas').first();
    await expect(canvas).toBeVisible();
    // No site header: the page fills the WebView.
    await expect(page.getByRole('banner')).toHaveCount(0);
    await page.waitForFunction(
      () => 'undefined' !== typeof (window as { __plan3d?: unknown }).__plan3d,
    );
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/pixel7-1-drawn.png` });

    // The model is not covered: only "View" and "Reset view" show until "View" is opened.
    const controls = page.getByTestId('view3d-controls');
    await expect(controls.getByRole('button')).toHaveText(['View', 'Reset view']);
    await controls.getByRole('button', { name: 'View', exact: true }).click();
    await expect(controls.getByRole('button', { name: 'Turn left' })).toBeVisible();
    await expect(controls.getByRole('group', { name: 'Lighting' })).toBeVisible();
    await controls.getByRole('button', { name: 'View', exact: true }).click();
    await expect(controls.getByRole('button')).toHaveCount(2);

    // One finger turns the view; two fingers pinch zoom (Chrome's touch input).
    const box = (await canvas.boundingBox())!;
    const c = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const cdp = await page.context().newCDPSession(page);
    const before = await camera(page);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ ...c, id: 0 }],
    });
    for (let i = 1; i <= 8; i++)
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: c.x + i * 12, y: c.y, id: 0 }],
      });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const turned = await camera(page);
    expect(turned.yaw).not.toBe(before.yaw);
    const at = (d: number) => [
      { x: c.x - d, y: c.y, id: 0 },
      { x: c.x + d, y: c.y, id: 1 },
    ];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(30) });
    for (let i = 1; i <= 8; i++)
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: at(30 + i * 10),
      });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
    expect((await camera(page)).dist).toBeLessThan(turned.dist);
    // Nothing scrolled or zoomed the page itself.
    expect(
      await page.evaluate(() => [window.scrollX, window.scrollY, visualViewport?.scale]),
    ).toEqual([0, 0, 1]);
    await page.screenshot({ path: `${SHOTS}/pixel7-2-turned-and-pinched.png` });

    // "Frame" (the button for double tap) rebuilds the view from its own framing.
    await send(page, { v: 1, type: 'frame' });
    await expect
      .poll(async () => Math.abs((await camera(page)).dist - before.dist), { timeout: 20_000 })
      .toBeLessThan(1e-6);
    await expect(canvas).toBeVisible();

    // Nothing left the page's own origin, and nothing carried a sign-in header.
    expect(requests.every((r) => new URL(r.url).origin === ON)).toBe(true);
    expect(requests.some((r) => r.auth)).toBe(false);
    const note = `${drawn.ms} ms by the page's clock; ${Date.now() - t0} ms wall to "drawn" here (desktop CPU, not a phone figure)`;
    test.info().annotations.push({ type: 'first-frame', description: note });
    process.stdout.write(`AHS-P08.2 first frame: ${note}\n`);

    // Step 3 (D-AHS-16): a lost WebGL context tells the app, which shows its drawn view instead.
    await page.evaluate(() => {
      const el = document.querySelector('[data-testid="phone-3d"] canvas') as HTMLCanvasElement;
      const gl = el.getContext('webgl2') ?? el.getContext('webgl');
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    });
    await expect
      .poll(async () =>
        (await said(page)).some(
          (m) => m.type === 'failed' && (m as { reason?: string }).reason === 'context_lost',
        ),
      )
      .toBe(true);
  });
});
