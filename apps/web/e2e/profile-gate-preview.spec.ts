import type { ProfessionalSelf } from '@tatva/contracts';
import { expect, type Page, type Route, test } from '@playwright/test';
import { expectNoSeriousAxe } from './ai-workspace-helpers';

/**
 * HZ-02 (web): the professional's checklist, "Preview as client" with the directory card, and why
 * the profile is hidden. The switches come from the stub (SPINE_E2E=on); the profile's reads are
 * answered here, because the rule itself runs against the real API and database in
 * apps/api/test/profile-gate.e2e.test.ts and profile-preview.e2e.test.ts. TEST FIXTURES only.
 */
test.skip(process.env.SPINE_E2E !== 'on', 'SPINE_E2E=on only');

const CHECKLIST = 'http://localhost:3000/professionals/checklist';
const id = (n: number) => `00000000-0000-4000-8000-0000000c${String(n).padStart(4, '0')}`;
const RULE =
  'Tatva lists only verified professionals with a complete profile. No one pays to appear higher.';
const ITEMS = {
  headline: ['A headline of 10 to 80 characters', 'It is the first line on your card.'],
  service_area: ['At least one area you work in', 'Clients search by area.'],
  cover: ['A logo or cover picture', 'Your card needs a picture.'],
  project_photos: ['A project with 3 photos', 'Clients choose by real work.'],
} as const;
type Code = keyof typeof ITEMS;
const JUMP: Record<Code, string> = {
  headline: 'profile.headline',
  service_area: 'registration.areas',
  cover: 'profile.cover',
  project_photos: 'portfolio',
};

const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

const CARPENTER = { id: id(2), slug: 'carpenters', name: 'Carpenter' };
/** The trade as the owner's own record carries it (fuller than the public card's). */
const TRADE = {
  ...CARPENTER,
  description: 'TEST trade',
  sort_order: 1,
  requires_registration: null,
  version: 1,
};
/** The owner's record, as `PATCH /professionals/me` answers it. */
const self = (headline: string): ProfessionalSelf => ({
  id: id(1),
  slug: 'test-studio',
  display_name: 'TEST Studio',
  business_name: null,
  headline,
  bio: null,
  primary_category: TRADE,
  categories: [TRADE],
  services: [],
  localities: [],
  years_experience: null,
  team_size: null,
  cover_file_id: null,
  cover_image_url: null,
  verification: { verified_at: null, checked_doc_types: [], coa_checked_at: null },
  projects: [],
  gstin: null,
  coa_registration_no: null,
  coa_checked_at: null,
  verification_status: 'not_started',
  verified_at: null,
  onboarding_step: null,
  onboarding_completed_at: null,
  profile_missing_items: [],
  publishing_suspended_at: null,
  pending_changes: {},
  own_projects: [],
  public: false,
  public_reason: null,
});

async function profile(page: Page, o: { missing: Code[]; reason: string | null }) {
  const state = { missing: [...o.missing], headline: null as string | null, sent: [] as unknown[] };
  await page.route('**/api/v1/**', async (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
    if (path === '/professionals/me/completeness')
      return json(route, 200, {
        missing: state.missing.map((code) => ({
          code,
          label: ITEMS[code][0],
          reason: ITEMS[code][1],
          jump_to: JUMP[code],
        })),
        visible: state.missing.length === 0 && o.reason === null,
        reason_if_hidden: o.reason,
        rule: RULE,
      });
    if (path === '/professionals/me/photo-checks')
      return json(route, 200, {
        profile_photo: null,
        logo: null,
        project_photos: { ready: 0, waiting: 0, needed: 3 },
      });
    if (path === '/professionals/me/preview')
      return json(route, 200, {
        preview_of: 'draft',
        banner: 'Only you can see this preview',
        profile: {
          id: id(1),
          slug: 'test-studio',
          display_name: 'TEST Studio',
          business_name: null,
          headline: state.headline,
          bio: null,
          primary_category: CARPENTER,
          categories: [CARPENTER],
          services: [],
          localities: [],
          years_experience: null,
          team_size: null,
          cover: null,
          verification: {
            verified_at: null,
            checked_doc_types: [],
            coa_checked_at: null,
            references_confirmed: 0,
            checks: [],
          },
          first_reply_median_s: null,
          projects: [],
          share_url: '/professionals/test-studio',
          viewer: null,
          is_sample: false,
        },
      });
    if (path === '/professionals/me' && route.request().method() === 'PATCH') {
      const body = route.request().postDataJSON() as { headline: string };
      state.sent.push(body);
      state.headline = body.headline;
      state.missing = state.missing.filter((c) => c !== 'headline');
      return json(route, 200, { professional: self(body.headline), review_required: false });
    }
    return json(route, 404, { error: { code: 'NOT_FOUND', message: 'x', details: {} } });
  });
  return state;
}

test('the checklist says why the profile is hidden and links each fix', async ({ page }) => {
  await profile(page, {
    missing: ['headline', 'service_area', 'cover', 'project_photos'],
    reason: 'Hidden: add a headline of 10 to 80 characters.',
  });
  await page.goto(CHECKLIST);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Hidden from clients, 4 things missing' }),
  ).toBeVisible();
  await expect(page.getByText('Hidden: add a headline of 10 to 80 characters.')).toBeVisible();
  await expect(page.getByText(RULE)).toBeVisible();
  const list = page.getByRole('list', { name: 'Profile checklist' });
  await expect(list.getByRole('listitem')).toHaveCount(7);
  await expect(list.getByText('Done', { exact: true })).toHaveCount(3);
  await expect(list.getByRole('link', { name: 'Add' })).toHaveAttribute(
    'href',
    '/professionals/register?step=areas',
  );
  await expect(list.getByRole('link', { name: 'Import a finished job' })).toHaveAttribute(
    'href',
    '/account/portfolio-import',
  );
  await list.getByRole('button', { name: /^Add: A logo or cover picture/ }).click();
  await expect(page.getByLabel('Choose a picture')).toBeVisible();
  await expectNoSeriousAxe(page);
});

test('a headline is checked, then sent, from the checklist', async ({ page }) => {
  const state = await profile(page, { missing: ['headline'], reason: 'Hidden: add a headline.' });
  await page.goto(CHECKLIST);
  await page.getByRole('button', { name: /^Add: A headline/ }).click();
  await page.getByLabel('Your headline').fill('Short');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Write 10 to 80 characters. You have 5.')).toBeVisible();
  expect(state.sent).toEqual([]);
  await page.getByLabel('Your headline').fill('Calm homes in small flats');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => state.sent).toEqual([{ headline: 'Calm homes in small flats' }]);
  // The checklist reads again: the item is ticked and the form has closed.
  await expect(
    page.getByRole('heading', { level: 1, name: 'Waiting for Tatva verification' }),
  ).toBeVisible();
  await expect(page.getByLabel('Your headline')).toHaveCount(0);
});

test('the preview shows the directory card and the profile, only to its owner', async ({
  page,
}) => {
  await profile(page, { missing: ['service_area'], reason: 'Hidden: add an area.' });
  await page.goto(CHECKLIST);
  await page.getByRole('button', { name: 'Preview as client' }).click();
  const preview = page.getByRole('article', { name: 'Preview as client' });
  await expect(preview.getByText('Only you can see this preview')).toBeVisible();
  await expect(preview.getByText('Your card in the directory')).toBeVisible();
  await expect(preview.getByText('TEST Studio').first()).toBeVisible();
  await expect(preview.getByText(/Not verified yet/).first()).toBeVisible();
  await expect(
    preview.getByText('Your phone number and documents are never shown to clients.'),
  ).toBeVisible();
  await expectNoSeriousAxe(page);
});

test('a complete profile that is not verified says it waits for Tatva', async ({ page }) => {
  await profile(page, { missing: [], reason: 'Waiting for Tatva verification.' });
  await page.goto(CHECKLIST);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Waiting for Tatva verification' }),
  ).toBeVisible();
});
