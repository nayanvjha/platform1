import { expect, test, type Locator, type Page } from '@playwright/test';
import { BASE, NOW, signIn, stubApi, THREAD, uid } from './member-fixtures';

/**
 * QA-07 FR-9: the website by keyboard alone, over the stub (TEST FIXTURES only). On each page Tab
 * reaches every control, in the order they appear, each one shows it has the focus, and the focus is
 * never stuck; Shift+Tab goes back. Dialogs keep the focus inside, close on Escape and give the focus
 * back to the button that opened them. Desktop project only: phones have no Tab key.
 *
 * Three CI steps run it: the default run (public pages), MEMBER_E2E=on (member pages) and
 * CANVAS_E2E=on with MOODBOARD_E2E=on (moodboard dialogs).
 *
 * The same pages and dialogs are also read as a screen reader is given them (`readAloud`): the
 * browser's accessibility tree, not a person listening.
 */
const PUBLIC = 'http://localhost:3000';
const member = process.env.MEMBER_E2E === 'on';
const moodboard = process.env.CANVAS_E2E === 'on' && process.env.MOODBOARD_E2E === 'on';

test.beforeEach(async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'phones have no Tab key');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1440, height: 900 });
});

interface Look {
  /** Position of the element in the page, or -1 when nothing has the focus. */
  at: number;
  name: string;
  /** On the screen, wholly or partly, while it has the focus. */
  seen: boolean;
}
interface Walk {
  elements: Element[];
  before: string;
  last: Element | null;
  look(el: Element): string;
  name(el: Element): string;
}
type WalkWindow = Window & { walk: Walk };

/**
 * Lists what Tab should stop at, puts the focus at the top of the page, and turns transitions off so
 * a ring is measured finished. An adopted sheet, since the page's own policy refuses style tags.
 */
async function begin(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const still = new CSSStyleSheet();
    still.replaceSync('*{transition:none!important;scroll-behavior:auto!important}');
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, still];

    const groups = new Set<string>();
    const elements = [
      ...document.querySelectorAll<HTMLElement>(
        'a[href],button,input,select,textarea,summary,[tabindex],[contenteditable="true"]',
      ),
    ].filter((el) => {
      if (el.tabIndex < 0 || el.matches(':disabled') || el.closest('[inert]')) return false;
      if (!el.checkVisibility({ visibilityProperty: true })) return false;
      if (el instanceof HTMLInputElement && el.type === 'hidden') return false;
      if (!(el instanceof HTMLInputElement) || el.type !== 'radio' || !el.name) return true;
      // Tab stops once in a set of radio buttons: at the chosen one, or the first.
      const set = [
        ...document.querySelectorAll<HTMLInputElement>(
          `input[type="radio"][name="${CSS.escape(el.name)}"]`,
        ),
      ].filter((r) => r.form === el.form);
      if (set.some((r) => r.checked)) return el.checked;
      if (groups.has(el.name)) return false;
      groups.add(el.name);
      return true;
    });

    const parts = (s: CSSStyleDeclaration) =>
      [s.outlineStyle, s.outlineWidth, s.outlineColor, s.boxShadow, s.borderColor].join('|') +
      `|${s.backgroundColor}|${s.textDecorationLine}`;
    (window as unknown as WalkWindow).walk = {
      elements,
      before: '',
      last: null,
      // How the control and what stands for it (its label, its frame) look. A ring is any change here.
      look(el) {
        const near = new Set<Element>([el]);
        for (let p = el.parentElement, i = 0; p && p !== document.body && i < 3; i += 1) {
          near.add(p);
          p = p.parentElement;
        }
        for (let n = el.nextElementSibling; n; n = n.nextElementSibling) near.add(n);
        return [...near]
          .map((n) =>
            [undefined, '::before', '::after'].map((x) => parts(getComputedStyle(n, x))).join('/'),
          )
          .join('\n');
      },
      name(el) {
        const words = el.getAttribute('aria-label') ?? el.getAttribute('name') ?? el.textContent;
        return `${el.tagName.toLowerCase()} "${(words ?? '').trim().replace(/\s+/g, ' ').slice(0, 60)}"`;
      },
    };
    // The next Tab starts from the top even where the page put the focus somewhere itself.
    document.body.tabIndex = -1;
    document.body.focus();
    document.body.removeAttribute('tabindex');
    window.scrollTo(0, 0);
    return elements.map((el) => (window as unknown as WalkWindow).walk.name(el));
  });
}

/** Where the focus is now, and whether the stop before it lost its ring when the focus left. */
const look = (page: Page) =>
  page.evaluate(() => {
    const { walk } = window as unknown as WalkWindow;
    const ringBefore = walk.last === null || walk.look(walk.last) !== walk.before;
    const nameBefore = walk.last ? walk.name(walk.last) : '';
    const el = document.activeElement;
    const none = !el || el === document.body || el === document.documentElement;
    walk.last = none ? null : el;
    walk.before = none ? '' : walk.look(el);
    const box = none ? null : el.getBoundingClientRect();
    const now: Look = {
      at: none ? -1 : [...document.querySelectorAll('*')].indexOf(el),
      name: none ? 'nothing' : walk.name(el),
      seen:
        !!box &&
        box.width > 0 &&
        box.height > 0 &&
        box.bottom > 0 &&
        box.right > 0 &&
        box.top < innerHeight &&
        box.left < innerWidth,
    };
    return { ringBefore, nameBefore, now, stop: none ? -1 : walk.elements.indexOf(el) };
  });

const CONTROLS = new Set(
  'link button textbox searchbox combobox checkbox radio switch tab menuitem slider spinbutton listbox'.split(
    ' ',
  ),
);

/**
 * What a screen reader is given: every control, picture and dialog has words, a page has one main
 * area, one top heading and no skipped heading level, a language and a title. `within` reads the
 * open dialog, which must be the only one and say its own name.
 */
async function readAloud(page: Page, label: string, within?: 'dialog') {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Accessibility.enable');
  const { nodes } = await cdp.send('Accessibility.getFullAXTree');
  await cdp.detach();
  const byId = new Map(nodes.map((n) => [n.nodeId, n]));
  const role = (n: (typeof nodes)[number]) => String(n.role?.value ?? '');
  const words = (n: (typeof nodes)[number]) => String(n.name?.value ?? '').trim();
  const isDialog = (n: (typeof nodes)[number]) => /^(alert)?dialog$/.test(role(n));
  const holds = (n: (typeof nodes)[number]) => {
    const all: typeof nodes = [];
    const go = (id: string) => {
      const child = byId.get(id);
      if (!child) return;
      if (!child.ignored) all.push(child);
      (child.childIds ?? []).forEach(go);
    };
    (n.childIds ?? []).forEach(go);
    return all;
  };

  // The list comes level by level; reading order is parent, then its children in turn.
  const spoken = nodes[0] ? holds(nodes[0]) : [];
  const dialogs = spoken.filter(isDialog);
  const read = within ? dialogs.flatMap(holds) : spoken;
  const faults: string[] = [];
  for (const n of [...read, ...dialogs]) {
    const r = role(n);
    if (words(n)) continue;
    if (CONTROLS.has(r) || r === 'image' || r === 'heading' || isDialog(n))
      faults.push(`a ${r} with no words`);
  }
  if (within) {
    if (dialogs.length !== 1) faults.push(`${dialogs.length} dialogs are read`);
    expect(read.length, `${label}: the dialog has something to read`).toBeGreaterThan(0);
  } else {
    const levels = spoken
      .filter((n) => role(n) === 'heading')
      .map((n) => ({
        level: Number(n.properties?.find((p) => p.name === 'level')?.value.value),
        text: words(n),
      }));
    const tops = levels.filter((h) => h.level === 1).length;
    if (tops !== 1) faults.push(`${tops} top headings`);
    levels.forEach((h, i) => {
      const last = levels[i - 1];
      if (last && h.level > last.level + 1)
        faults.push(`the heading "${h.text}" skips from level ${last.level} to ${h.level}`);
    });
    const mains = spoken.filter((n) => role(n) === 'main').length;
    if (mains !== 1) faults.push(`${mains} main areas`);
    if (!(await page.evaluate(() => document.documentElement.lang))) faults.push('no language');
    if (!(await page.title())) faults.push('no title');
  }
  expect(faults, `${label}, read aloud`).toEqual([]);
}

/** Tab from the top of the page to its end, then one step back. */
async function walkPage(page: Page, label: string) {
  await readAloud(page, label);
  expect(
    await page
      .locator('[tabindex]')
      .evaluateAll((all) =>
        all.filter((e) => (e as HTMLElement).tabIndex > 0).map((e) => e.outerHTML.slice(0, 120)),
      ),
    `${label}: no control jumps the queue`,
  ).toEqual([]);
  const expected = await begin(page);
  expect(expected.length, `${label}: the page has controls`).toBeGreaterThan(3);

  const reached = new Set<number>();
  const faults: string[] = [];
  let before: Look | null = null;
  let twoBack: Look | null = null;
  let ended = false;
  // A control that appears on the way (a bar that slides in) is one more stop, not a fault.
  for (let i = 0; i < expected.length + 40; i += 1) {
    await page.keyboard.press('Tab');
    const { ringBefore, nameBefore, now, stop } = await look(page);
    if (!ringBefore) faults.push(`no visible focus on ${nameBefore}`);
    // Past the last control the browser takes the focus out of the page, or round to the top.
    if (now.at === -1 && !before) continue;
    if (now.at === -1 || (before?.at !== now.at && stop === Math.min(...reached))) {
      ended = true;
      break;
    }
    if (before && now.at === before.at) {
      faults.push(`the focus is stuck on ${now.name}`);
      break;
    }
    if (before && now.at < before.at) faults.push(`${now.name} comes after ${before.name}`);
    if (!now.seen) faults.push(`${now.name} is off the screen while it has the focus`);
    if (stop !== -1) reached.add(stop);
    twoBack = before;
    before = now;
  }
  if (!ended) faults.push('Tab never came to the end of the page');
  // Only what is still there counts: a control the page took away on the way cannot be reached.
  const still = await page.evaluate(() =>
    (window as unknown as WalkWindow).walk.elements.map(
      (el) => el.isConnected && el.checkVisibility({ visibilityProperty: true }),
    ),
  );
  expected.forEach((name, i) => {
    if (!reached.has(i) && still[i]) faults.push(`Tab never reaches ${name}`);
  });
  expect(faults, label).toEqual([]);

  if (!twoBack || !before) return;
  await page.evaluate((at) => {
    document.querySelectorAll<HTMLElement>('*')[at]?.focus();
  }, before.at);
  await page.keyboard.press('Shift+Tab');
  expect((await look(page)).now.name, `${label}: Shift+Tab goes back`).toBe(twoBack.name);
}

/** Opens a dialog from the keyboard, goes round inside it both ways, and leaves with Escape. */
async function walkDialog(page: Page, opener: Locator, dialog: Locator, label: string) {
  await opener.focus();
  await page.keyboard.press('Enter');
  await expect(dialog, label).toBeVisible();
  // The browser's own modal dialog lets Tab out to the browser bar, never to the page behind it.
  const inside = () =>
    dialog.evaluate(
      (d) =>
        d.contains(document.activeElement) ||
        (d.matches('dialog:modal') && document.activeElement === document.body),
    );
  await expect.poll(inside, `${label}: the focus moves in`).toBe(true);
  // What the dialog reads arrives first, so no control goes away under the focus.
  await page.waitForTimeout(500);
  await readAloud(page, label, 'dialog');
  const controls = await dialog.locator('a[href],button,input,select,textarea').count();
  for (const key of ['Tab', 'Shift+Tab'])
    for (let i = 0; i < controls + 2; i += 1) {
      await page.keyboard.press(key);
      expect(await inside(), `${label}: ${key} stays inside`).toBe(true);
    }
  await page.keyboard.press('Escape');
  await expect(dialog, `${label}: Escape closes it`).toHaveCount(0);
  await expect(opener, `${label}: the focus goes back`).toBeFocused();
}

test.describe('public pages by keyboard (QA-07)', () => {
  test.skip(member || moodboard, 'the default run');

  // These pages post one "section viewed" event as they open. This server has no API behind that
  // address, and the event then sometimes stays open, so the page never counted as quiet.
  test.beforeEach(({ page }) =>
    page.route('**/api/v1/events', (route) => route.fulfill({ status: 202, json: {} })),
  );

  const PAGES = [
    '/',
    '/professionals',
    '/professionals/rohit-bansal',
    '/products',
    '/products/bed',
    '/product',
    '/studio',
    '/ai',
    '/pricing',
    '/ideas',
    '/ideas/00000000-0000-4000-8000-0000000d0301',
  ];
  for (const path of PAGES)
    test(`Tab goes through ${path}`, async ({ page }) => {
      const res = await page.goto(`${PUBLIC}${path}`);
      expect(res?.status()).toBe(200);
      await page.waitForLoadState('networkidle');
      await walkPage(page, path);
    });

  test('the site menu on a narrow window', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${PUBLIC}/`);
    await page.waitForLoadState('networkidle');
    const menu = page.getByRole('dialog', { name: 'Menu' });
    await walkDialog(page, page.getByTestId('site-menu-button'), menu, 'site menu');
  });
});

test.describe('member pages by keyboard (QA-07)', () => {
  test.skip(!member, 'MEMBER_E2E=on only');

  const PAGES = [
    { path: '/home', ready: 'Waiting on you' },
    { path: `/inbox?c=${THREAD}`, ready: 'Attachments and voice notes' },
    { path: '/inbox?segment=updates', ready: 'Studio Aangan replied' },
    { path: '/library', ready: 'Warm kitchens' },
    { path: '/account', ready: 'Chrome on Mac' },
  ];
  for (const p of PAGES)
    test(`Tab goes through ${p.path.replace(THREAD, 'a conversation')}`, async ({
      page,
      context,
    }) => {
      await signIn(context);
      await stubApi(page);
      await page.goto(`${BASE}${p.path}`);
      await expect(page.getByText(p.ready).first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      await walkPage(page, p.path);
    });

  test('the Tatva AI choice in Account opens a dialog that keeps the focus', async ({
    page,
    context,
  }) => {
    await signIn(context);
    await stubApi(page);
    await page.route('**/api/v1/ai/status', (route) =>
      route.fulfill({
        json: {
          enabled: true,
          paused: false,
          consent: { required: false, given_at: NOW, notice_id: uid(9), notice_version: '1' },
          active_run_id: null,
          capabilities: {},
          data_processing_regions: [],
        },
      }),
    );
    await page.goto(`${BASE}/account`);
    const opener = page.getByRole('button', { name: 'Turn off Tatva AI processing' });
    await expect(opener).toBeVisible();
    await walkDialog(page, opener, page.getByRole('alertdialog'), 'Tatva AI choice');
  });
});

test.describe('moodboard dialogs by keyboard (QA-07)', () => {
  test.skip(!moodboard, 'CANVAS_E2E=on and MOODBOARD_E2E=on only');

  test('every dialog in the header keeps the focus and closes on Escape', async ({
    page,
    context,
  }) => {
    test.setTimeout(180_000);
    await page.route('**/api/v1/**', async (route) => {
      const u = new URL(route.request().url());
      if (u.pathname.endsWith('/realtime/tickets')) return route.fulfill({ status: 503, json: {} });
      const response = await route.fetch({ url: `http://127.0.0.1:4100${u.pathname}${u.search}` });
      return route.fulfill({ response });
    });
    await context.addCookies([
      {
        name: '__Host-tatva_member',
        value: 'e2e-canvas',
        domain: 'localhost',
        path: '/',
        secure: true,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    await page.goto(`${PUBLIC}/canvas`);
    await page.getByRole('button', { name: /^New (canvas|moodboard)$/ }).click();
    await page.waitForURL(/\/canvas\/[0-9a-f-]{36}$/);
    await expect(page.getByTestId('canvas-stage')).toHaveAttribute('data-ready', 'true');
    for (const [button, dialog] of [
      ['canvas-export', 'export-dialog'],
      ['canvas-assist', 'assist-dialog'],
      ['canvas-colours', 'palette-dialog'],
      ['canvas-list', 'moodboard-list-dialog'],
      ['canvas-notes', 'moodboard-notes-dialog'],
      ['canvas-share', 'share-dialog'],
    ] as const)
      await walkDialog(page, page.getByTestId(button), page.getByTestId(dialog), dialog);
  });
});
