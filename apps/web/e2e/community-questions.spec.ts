import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { HomeStory, HomesPage, MyPhotoQuestion, ProPhotoQuestion } from '@tatva/contracts';
import { expect, test, type Page, type Route } from '@playwright/test';

/**
 * PT-09 (web): Homes, Following, the home story, the ask form, My questions and the professional's
 * Questions, against the stub API at 1440, 768 and 375 px. The member's own lists are answered per
 * test (the rules are in apps/api/test). Runs only with COMMUNITY_E2E=on, and one worker, because
 * the stub holds one public switch. Pictures are kept only when SHOTS_DIR names a folder.
 */
test.skip(process.env.COMMUNITY_E2E !== 'on', 'COMMUNITY_E2E=on only');

const BASE = 'http://localhost:3000';
const STUB = 'http://127.0.0.1:4100';
const WIDTHS = [
  { width: 1440, height: 900 },
  { width: 768, height: 1024 },
  { width: 375, height: 812 },
] as const;
const AXE = createRequire(join(process.cwd(), 'package.json')).resolve('axe-core/axe.min.js');
const PHOTOS = ['bedroom-panelled-headboard', 'living-evening-window', 'living-panelled-cove'].map(
  (n) => readFileSync(join(process.cwd(), 'public/wall-samples', `${n}.jpg`)),
);
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
const refused = (code: string, details: object = {}) => ({
  error: { code, message: code, details, request_id: 'e2e' },
});

const setPublic = (on: boolean) =>
  fetch(`${STUB}/__e2e/community?public=${on ? 'on' : 'off'}`, { method: 'POST' });
const homes = async (): Promise<HomeStory[]> =>
  ((await (await fetch(`${STUB}/api/v1/community/homes`)).json()) as HomesPage).data;

async function shot(page: Page, name: string, fullPage = true) {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  // Pictures below the fold load as they are reached.
  if (fullPage)
    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += 400) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 40));
      }
      window.scrollTo(0, 0);
    });
  await page.screenshot({ path: join(dir, `${name}-${page.viewportSize()!.width}.png`), fullPage });
}

/**
 * Nothing in the page's own content past the edge, and no serious accessibility fault. The signed-in
 * site header is measured by its own specs, not here.
 */
async function sound(page: Page) {
  expect(
    await page.evaluate(() =>
      [...document.querySelectorAll('main, main *')]
        .filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1)
        .map((e) => e.outerHTML.slice(0, 80)),
    ),
  ).toEqual([]);
  // Measured at the end of the page: the phone's fixed bottom bar covers whatever passes under it
  // while scrolling, but must leave the last control free.
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.addScriptTag({ path: AXE });
  const bad = await page.evaluate(async () => {
    const w = window as unknown as {
      axe: {
        run: (
          c: Element,
          o: object,
        ) => Promise<{
          violations: { id: string; impact: string | null; nodes: { target: string[] }[] }[];
        }>;
      };
    };
    const r = await w.axe.run(document.body, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    });
    return r.violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join('; ')}`);
  });
  expect(bad).toEqual([]);
  await page.evaluate(() => window.scrollTo(0, 0));
}

const signIn = (page: Page, value = 'e2e-member') =>
  page.context().addCookies(
    [
      { name: '__Host-tatva_member', value, httpOnly: true },
      { name: '__Host-tatva_csrf', value: 'e2e-csrf', httpOnly: false },
    ].map((c) => ({
      ...c,
      domain: 'localhost',
      path: '/',
      secure: true,
      sameSite: 'Lax' as const,
    })),
  );

test.beforeEach(async ({ page }) => {
  await setPublic(false);
  await page.route('**/api/v1/**', async (route) => {
    const url = new URL(route.request().url());
    const r = await route.fetch({ url: `${STUB}${url.pathname}${url.search}` });
    await route.fulfill({ response: r });
  });
  let n = 0;
  const known = new Map<string, number>();
  await page.route('**/images/**', (route) => {
    const file = new URL(route.request().url()).pathname.split('/')[2]!;
    if (!known.has(file)) known.set(file, n++ % PHOTOS.length);
    return route.fulfill({ contentType: 'image/jpeg', body: PHOTOS[known.get(file)!] });
  });
});
test.afterAll(() => setPublic(false));

test('Homes: stories and filters without script-only controls', async ({ page }) => {
  for (const size of WIDTHS) {
    await page.setViewportSize(size);
    await page.goto(`${BASE}/community`);
    const nav = page.getByRole('navigation', { name: 'Community sections' });
    await expect(nav.getByRole('link')).toHaveText(['Homes', 'Following', 'My questions']);
    await expect(page.getByTestId('home-story')).toHaveCount(3);
    await expect(page.getByText(/follower/i)).toHaveCount(0);
    await sound(page);
    await shot(page, '01-homes');
  }
  await page.getByLabel('Room').selectOption('kitchen');
  await page.getByRole('button', { name: 'Show homes' }).click();
  await expect(page).toHaveURL(/room=kitchen/);
  await expect(page.getByTestId('home-story')).toHaveCount(1);
  await expect(page.getByLabel('Room')).toHaveValue('kitchen');
  await page.goto(`${BASE}/community?room=pooja`);
  await expect(page.getByRole('heading', { name: 'No homes match' })).toBeVisible();
  await shot(page, '02-homes-no-match');
  await page.goto(`${BASE}/community?style=japandi`);
  await expect(page.getByRole('heading', { name: "Homes didn't load" })).toBeVisible();
  await page.goto(`${BASE}/community?segment=professionals`);
  await expect(page.getByTestId('community-pros')).toBeVisible();
});

test('a home story: follow, ask in private, and a refusal in plain words', async ({ page }) => {
  await signIn(page);
  const [home] = await homes();
  let following = false;
  const asked: unknown[] = [];
  await page.route('**/api/v1/community/homes/*', (r) =>
    json(r, 200, {
      project_id: home!.project_id,
      professional: home!.professional,
      following,
      can_follow: true,
      ask: 'ask',
    }),
  );
  await page.route('**/api/v1/follows/professional/*', (r) => {
    following = r.request().method() === 'PUT';
    return following
      ? json(r, 200, { kind: 'professional', id: home!.professional.id, following: true })
      : r.fulfill({ status: 204 });
  });
  await page.route('**/api/v1/photos/*/questions', (r) => {
    asked.push(r.request().postDataJSON());
    return json(r, 422, refused('BLOCKED_TEXT'));
  });
  for (const size of WIDTHS) {
    following = false;
    await page.setViewportSize(size);
    await page.goto(`${BASE}/community`);
    await page.getByTestId('home-story').first().click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(home!.title);
    await page.getByRole('button', { name: 'Follow Rohit Bansal' }).click();
    await expect(page.getByRole('button', { name: /^Following Rohit Bansal/ })).toBeVisible();
    const asks = page.getByRole('button', { name: /^Ask about this photo/ });
    await expect(asks).toHaveCount(4);
    await expect(page.getByTestId('published-answers')).toHaveCount(0);
    await sound(page);
    await shot(page, '03-story');
    await asks.first().click();
    const sheet = page.getByRole('dialog', { name: 'Ask about this photo' });
    await expect(sheet.getByTestId('ask-note')).toHaveText(
      'Only Rohit Bansal can answer. The answer is private to you.',
    );
    await sheet.getByLabel('Your question').fill('Which laminate is this? Call 98xxxxxx01');
    await sheet.getByRole('button', { name: 'Send' }).click();
    await expect(sheet.getByRole('alert')).toContainText('Take out the phone number');
    await sound(page);
    await shot(page, '04-ask', false);
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
  }
  expect(asked).toHaveLength(3);
});

test('published answers and the words about them show only while the public switch is on', async ({
  page,
}) => {
  await signIn(page);
  const [home] = await homes();
  let reads = 0;
  await page.route('**/api/v1/community/homes/*', (r) =>
    json(r, 200, {
      project_id: home!.project_id,
      professional: home!.professional,
      following: false,
      can_follow: true,
      ask: 'ask',
    }),
  );
  await page.route('**/api/v1/portfolio-images/*/questions', (r) => {
    reads += 1;
    return json(r, 200, {
      data: r.request().url().includes(id(9601))
        ? [
            {
              id: id(1),
              question: 'Which stone is on the counter?',
              answer: 'Black granite with a leather finish.',
              professional: home!.professional,
              answered_at: '2026-12-21T06:00:00.000Z',
            },
          ]
        : [],
    });
  });
  const url = `${BASE}/professionals/${home!.professional.slug}/work/${home!.project_id}`;
  await page.goto(url);
  await expect(page.getByRole('button', { name: /^Ask about this photo/ }).first()).toBeVisible();
  expect(reads).toBe(0);
  await setPublic(true);
  await page.setViewportSize(WIDTHS[2]);
  await page.goto(url);
  await expect(page.getByText('Black granite with a leather finish.')).toBeVisible();
  await page
    .getByRole('button', { name: /^Ask about this photo/ })
    .first()
    .click();
  await expect(page.getByTestId('ask-note')).toContainText(
    'Answers they publish are shown to everyone.',
  );
  await page.keyboard.press('Escape');
  await shot(page, '05-story-public-answer');
});

test('a visitor who asks or opens Following signs in first and comes back', async ({ page }) => {
  await page.setViewportSize(WIDTHS[2]);
  await page.goto(`${BASE}/community?segment=following`);
  await expect(
    page.getByRole('heading', { name: 'Sign in to follow professionals' }),
  ).toBeVisible();
  await shot(page, '06-following-signed-out');
  await page.getByRole('main').getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fcommunity%3Fsegment%3Dfollowing/);
});

test('Following: what is new, who I follow, and an empty list that suggests', async ({ page }) => {
  await signIn(page);
  const all = await homes();
  const pro = all[0]!.professional;
  let list = all.slice(1);
  let pros = [pro];
  await page.route('**/api/v1/community/following*', (r) =>
    json(r, 200, { data: list, next_cursor: null, professionals: pros, boards: [] }),
  );
  await page.goto(`${BASE}/community?segment=following`);
  await expect(page.getByTestId('home-story')).toHaveCount(2);
  await expect(page.getByText('New', { exact: true })).toHaveCount(0);
  list = all;
  await page.reload();
  await expect(page.getByText('New', { exact: true })).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'Boards you follow' })).toHaveCount(0);
  await sound(page);
  await shot(page, '07-following');
  list = [];
  pros = [];
  for (const size of WIDTHS) {
    await page.setViewportSize(size);
    await page.reload();
    await expect(
      page.getByText('Follow a professional to see their new projects here.'),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Follow Rohit Bansal' })).toBeVisible();
    await sound(page);
    await shot(page, '08-following-empty');
  }
});

const photo = (home: HomeStory) => ({
  image_id: id(9601),
  project_id: home.project_id,
  project_title: home.title,
  image: { ...home.cover, url: '/images/a/thumb' },
});
const common = {
  question_held: false,
  answer: null,
  answer_held: false,
  answer_public: false,
  decline_reason: null,
  asked_at: '2026-12-22T06:00:00.000Z',
  expires_at: '2026-12-25T06:00:00.000Z',
  answered_at: null,
};

test('My questions: where each one stands', async ({ page }) => {
  await signIn(page);
  const [home] = await homes();
  const q = (n: number, question: string, over: Partial<MyPhotoQuestion> = {}) => ({
    ...common,
    id: id(n),
    status: 'waiting',
    question,
    photo: photo(home!),
    professional: home!.professional,
    offer_consultation: false,
    ...over,
  });
  await page.route('**/api/v1/me/questions*', (r) =>
    json(r, 200, {
      data: [
        q(1, 'Which laminate is on the tall units?'),
        q(2, 'What is the counter made of?', {
          status: 'answered',
          answer: 'Black granite with a leather finish.',
          answered_at: '2026-12-22T09:00:00.000Z',
        }),
        q(3, 'How much did this kitchen cost?', {
          status: 'declined',
          decline_reason: 'too_specific',
          offer_consultation: true,
        }),
        q(4, 'Who made the handles?', { status: 'expired', offer_consultation: true }),
        q(5, 'Is the floor tile matt?', { status: 'answered', answer_held: true }),
      ],
      next_cursor: null,
    }),
  );
  for (const size of WIDTHS) {
    await page.setViewportSize(size);
    await page.goto(`${BASE}/community?segment=questions`);
    await expect(page.getByTestId('question')).toHaveCount(5);
    await expect(page.getByRole('link', { name: 'Request a consultation' })).toHaveCount(2);
    await expect(page.getByText(/everyone/)).toHaveCount(0);
    await sound(page);
    await shot(page, '09-my-questions');
  }
});

test("the professional's Questions: answer in private, or decline with a reason", async ({
  page,
}) => {
  await signIn(page, 'e2e-pro');
  const [home] = await homes();
  const q = (n: number, question: string | null, over: Partial<ProPhotoQuestion> = {}) => ({
    ...common,
    id: id(n),
    status: 'waiting',
    question,
    photo: photo(home!),
    asker_first_name: 'Asha',
    publish_wished: false,
    ...over,
  });
  const sent: { url: string; body: unknown }[] = [];
  await page.route('**/api/v1/professionals/me/questions*', (r) =>
    json(r, 200, {
      data: [
        q(1, 'Which laminate is on the tall units?'),
        q(2, null, { question_held: true, asker_first_name: null }),
      ],
      next_cursor: null,
    }),
  );
  await page.route('**/api/v1/questions/**', (r) => {
    sent.push({ url: new URL(r.request().url()).pathname, body: r.request().postDataJSON() });
    return json(r, 200, q(1, 'Which laminate is on the tall units?', { status: 'answered' }));
  });
  for (const size of WIDTHS) {
    await page.setViewportSize(size);
    await page.goto(`${BASE}/pro/questions`);
    await expect(page.getByTestId('question')).toHaveCount(2);
    await sound(page);
    await shot(page, '10-pro-questions');
    await page.getByRole('button', { name: 'Answer', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Answer the question' });
    await expect(sheet.getByRole('checkbox')).toHaveCount(0);
    await expect(sheet.getByText('Only the person who asked can read your answer.')).toBeVisible();
    await sheet.getByLabel('Your answer').fill('Merino, matt finish.');
    await sound(page);
    await shot(page, '11-pro-answer', false);
    await sheet.getByRole('button', { name: 'Send answer' }).click();
    await expect(page.getByText('Answer sent.')).toBeVisible();
  }
  expect(sent[0]).toEqual({
    url: `/api/v1/questions/${id(1)}/answer`,
    body: { answer: 'Merino, matt finish.', publish: false },
  });
  // FR-9: report the question and block the person, without ever holding their user id.
  const safety: { url: string; body: unknown }[] = [];
  await page.route(/\/api\/v1\/(reports|blocks)$/, (r) => {
    const path = new URL(r.request().url()).pathname;
    safety.push({ url: path, body: r.request().postDataJSON() });
    return path.endsWith('/reports')
      ? json(r, 201, { report_id: id(70), status: 'open' })
      : json(r, 201, {
          blocked_user_id: id(71),
          created_at: common.asked_at,
          blocked_user: {
            user_id: id(71),
            display_name: 'Asha',
            is_professional: false,
            avatar: null,
            blocked_at: common.asked_at,
          },
        });
  });
  for (const size of WIDTHS) {
    await page.setViewportSize(size);
    await page.getByRole('button', { name: /^Report or block/ }).click();
    const report = page.getByRole('dialog', { name: 'Report this question' });
    await report.getByLabel('Spam').check();
    await sound(page);
    await shot(page, '14-report', false);
    await report.getByRole('button', { name: 'Block Asha' }).click();
    await expect(report.getByRole('heading', { name: 'Block Asha?' })).toBeVisible();
    await sound(page);
    await shot(page, '15-block', false);
    await page.keyboard.press('Escape');
  }
  expect(safety).toEqual([]);
  await page.getByRole('button', { name: /^Report or block/ }).click();
  const report = page.getByRole('dialog', { name: 'Report this question' });
  await report.getByLabel('Spam').check();
  await report.getByLabel('Also block Asha').check();
  await report.getByRole('button', { name: 'Send report' }).click();
  await expect(page.getByText('Asha is blocked.').first()).toBeVisible();
  expect(safety).toEqual([
    {
      url: '/api/v1/reports',
      body: { target_type: 'photo_question', target_id: id(1), reason: 'spam' },
    },
    { url: '/api/v1/blocks', body: { question_id: id(1) } },
  ]);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Decline' }).first().click();
  const decline = page.getByRole('dialog', { name: 'Decline the question' });
  await decline.getByLabel('I cannot answer right now').check();
  await shot(page, '12-pro-decline', false);
  await decline.getByRole('button', { name: 'Decline' }).click();
  await expect(page.getByText('Declined. They have been told.')).toBeVisible();
  expect(sent.at(-1)).toMatchObject({ body: { reason: 'no_time' } });
  await setPublic(true);
  await page.reload();
  await page.getByRole('button', { name: 'Answer', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: /Publish this answer/ })).not.toBeChecked();
  await shot(page, '13-pro-answer-public', false);
});
