import {
  blankDraftLine,
  JOB_START_WORDS as J,
  JOURNEY_STAGE_KEYS,
  PANEL_SECTION_KEYS,
  PANEL_WORDS as P,
  QUOTE_BUILDER_WORDS as B,
  QUOTE_WORDS as Q,
  START_CHECKLIST_KEYS,
  START_CHECKLIST_LABEL,
} from '@tatva/contracts';
import { expect, type Page, test } from '@playwright/test';
import { expectNoSeriousAxe } from './ai-workspace-helpers';

// INT-05 to INT-07 on the web: the professional builds and sends a quote; the homeowner compares two,
// accepts one with a fee option, and the job starts with its milestones; the project shows its steps
// and its Brain. QUOTES_E2E=on turns the switches on in the stub; the browser's API calls are answered
// here by a small in-memory job. CI runs it on `desktop` and `mobile`. TEST FIXTURES only.
test.skip(process.env.QUOTES_E2E !== 'on', 'QUOTES_E2E=on only');

// The stub's one project, so the page's own server reads answer too.
const PID = '00000000-0000-4000-8000-00000000a010';
const JOB = '00000000-0000-4000-8000-00000000b021';
const JOB2 = '00000000-0000-4000-8000-00000000b022';
const A = '00000000-0000-4000-8000-00000000b0a1';
const B2 = '00000000-0000-4000-8000-00000000b0b1';
const MS = '00000000-0000-4000-8000-00000000b0c1';
const KEY = '00000000-0000-4000-8000-00000000b0c2';
const T = '2026-12-01T06:00:00.000Z';
const BASE = 'http://localhost:3000';
const m = (n: number) => ({ paise: n * 100, display: `₹${n.toLocaleString('en-IN')}` });

const doc = (status: string) => ({
  title: 'Estimate',
  version: 1,
  status,
  quote_number: status === 'draft' ? null : 'QT/2026-27/0004',
  sent_on: status === 'draft' ? null : '2026-12-01',
  valid_until: '2026-12-31',
  expired: false,
  business: {
    business_name: 'Shah Interiors',
    address: 'Fixture street, Gurugram',
    state_code: '06',
    gstin: null,
    phone: null,
    email: null,
  },
  business_note: null,
  professional_verified: true,
  rooms: ['Kitchen', 'Living room'].map((room, i) => ({
    room,
    total: m(62_000),
    lines: [
      {
        line_id: i === 0 ? A : B2,
        kind: 'item',
        label: i === 0 ? 'Base cabinets' : 'TV unit',
        description: null,
        unit: 'nos',
        quantity: 2,
        length: null,
        width: null,
        rate: m(31_000),
        discount: m(0),
        amount: m(62_000),
        tax_treatment: 'taxable',
        tax_rate_percent: 18,
      },
    ],
  })),
  totals: {
    subtotal: m(124_000),
    discount: m(0),
    tax: m(22_320),
    round_off: m(0),
    total: m(146_320),
  },
  tax_rows: [
    {
      rate_percent: 18,
      taxable: m(124_000),
      cgst: m(11_160),
      sgst: m(11_160),
      igst: null,
      tax: m(22_320),
    },
  ],
  fee_options: [
    {
      fee_option_id: A,
      title: 'Design only',
      total: m(50_000),
      agreed: m(196_320),
      stages: [m(78_528), m(117_792)],
    },
    {
      fee_option_id: B2,
      title: 'Design and site',
      total: m(90_000),
      agreed: m(236_320),
      stages: [m(94_528), m(141_792)],
    },
  ].map((o) => ({
    ...o,
    scope: 'Drawings for two rooms',
    deliverables: '',
    exclusions: '',
    fee: o.total,
    tax: m(0),
  })),
  ...(status === 'accepted' ? { chosen_fee_option_id: B2 } : {}),
  milestones: [
    { title: 'Start', amount: m(58_528), planned_date: '2027-01-04', percent: 40 },
    { title: 'Finish', amount: m(87_792), planned_date: '2027-02-04', percent: 60 },
  ],
  amount_in_words: '',
  payment_terms: '40% at the start, 60% at the finish.',
  terms: '',
  payment_instructions: '',
  notes: [],
  issues: [],
});

const milestone = {
  id: MS,
  milestone_key: KEY,
  seq: 1,
  title: 'Start',
  agreed_condition: 'Carcasses fixed and level',
  agreed_amount_paise: 3_600_000,
  planned_date: '2027-01-04',
  due_date: '2027-01-04',
  status: 'planned',
  note: null,
  estimate_version: 1,
  started_at: null,
  submitted_at: null,
  confirmed_at: null,
  slip: { moves: 0, days: 0 },
  evidence_count: 0,
};

const fact = (key: string, text: string, evidence = 'project_provided', kind = 'brief') => ({
  key,
  text,
  detail: null,
  evidence,
  source: { label: kind === 'brief' ? 'Your brief' : 'The quote', ref: { kind, id: null } },
});

async function route(page: Page) {
  const s = {
    accepted: false,
    sent: false,
    settled: false,
    /** The job is on no project yet. */
    loose: false,
    calls: [] as string[],
  };
  await page.route('**/api/v1/**', async (r) => {
    const u = new URL(r.request().url());
    const p = u.pathname.replace('/api/v1', '');
    const method = r.request().method();
    const json = (body: unknown) =>
      r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (method !== 'GET') s.calls.push(`${method} ${p} ${r.request().postData() ?? ''}`);
    const summary = {
      version: 1,
      status: s.accepted ? 'accepted' : 'sent',
      total_paise: 14_632_000,
      line_count: 2,
      sent_at: T,
      decided_at: s.accepted ? T : null,
    };
    const project = {
      id: JOB,
      conversation_id: '00000000-0000-4000-8000-00000000b051',
      title: 'Kitchen and living room',
      status: s.accepted ? 'active' : 'proposed',
      my_side: 'homeowner',
      professional_name: 'Ankit Sharma',
      homeowner: { display_name: 'Priya Kapoor', is_former_member: false },
      design: null,
      board_id: null,
      accepted_estimate_version: s.accepted ? 1 : null,
      accepted_at: s.accepted ? T : null,
      closed_at: null,
      cancelled_at: null,
      cancel_code: null,
      cancel_reason: null,
      current_estimate: summary,
      needs_me: s.accepted ? [] : ['review_estimate'],
      frozen: false,
      created_at: T,
      updated_at: T,
    };
    const j = `/projects/${JOB}`;
    const h = `/home-projects/${PID}`;
    switch (p) {
      case j:
        return json(project);
      case `${j}/milestones`:
        return json({ data: s.accepted ? [milestone] : [] });
      case `${j}/milestones/${MS}`:
        return json({ ...milestone, date_changes: [], evidence: [] });
      case `${j}/issues`:
        return json({ data: [], next_cursor: null, rooms: [] });
      case `${j}/activity`:
        return json({ data: [], next_cursor: null });
      case `${j}/estimates/1/staleness`:
        return json({
          stale: false,
          reason: null,
          plan_id: null,
          from_plan_version: null,
          to_plan_version: null,
          changed: [],
          removed: [],
          added: [],
          spec_changed: [],
        });
      case `${j}/estimates/1/document`:
        return json(doc(s.accepted ? 'accepted' : 'sent'));
      case `${j}/estimates/1/accept`:
        s.accepted = true;
        return json(project);
      case '/home-projects': {
        const home = { id: PID, name: 'Our flat', archived: false, plan_count: 0, cover: null };
        return r.request().method() === 'POST'
          ? json({
              ...home,
              updated_at: T,
              brief: null,
              requirements: null,
              design: null,
              plans: [],
            })
          : json({ items: [{ ...home, updated_at: T }], next_cursor: null });
      }
      case `${j}/start-checklist/project`:
      case `${j}/start-checklist`:
        if (p.endsWith('/project')) s.loose = false;
        return json({
          job_id: JOB,
          home_project_id: s.loose ? null : PID,
          quote_number: 'QT/2026-27/0004',
          version: 1,
          total: m(236_320),
          option: { title: 'Design and site', total: m(90_000) },
          people: [
            { name: 'Priya', role: 'you' },
            { name: 'Ankit Sharma', role: 'professional' },
          ],
          items: START_CHECKLIST_KEYS.map((key) => ({
            key,
            label: START_CHECKLIST_LABEL[key],
            done: false,
          })),
          show: true,
        });
      case `${h}/jobs`:
        return json({
          data: [
            { id: JOB, professional_name: 'Ankit Sharma' },
            { id: JOB2, professional_name: 'Meera Iyer' },
          ].map((x) => ({
            ...x,
            title: 'Kitchen',
            status: 'proposed',
            accepted_estimate_version: null,
            updated_at: T,
          })),
        });
      case `${h}/quotes/compare`:
        return json({
          jobs: [
            { job_id: JOB, professional_name: 'Ankit Sharma', total: m(146_320), difference: null },
            {
              job_id: JOB2,
              professional_name: 'Meera Iyer',
              total: m(105_320),
              difference: 'Rs 41,000 lower',
            },
          ].map((x) => ({
            ...x,
            version: 1,
            valid_until: '2026-12-31',
            expired: false,
            discount: m(0),
            tax: m(22_320),
            fee_options: [],
          })),
          rooms: [
            {
              room: 'Kitchen',
              totals: [m(62_000), m(41_000)],
              differences: [null, 'Rs 21,000 lower'],
            },
            { room: 'Bath', totals: [null, m(20_000)], differences: [null, null] },
          ],
        });
      case `${h}/journey`:
        return json({
          project_id: PID,
          stages: JOURNEY_STAGE_KEYS.map((key, i) => ({
            key,
            state: i < 2 ? 'done' : i === 2 ? 'current' : 'todo',
            counts: i === 0 ? ['5 saved ideas'] : i === 5 ? ['2 quotes received'] : [],
            link: i < 2 ? { kind: i === 0 ? 'ideas' : 'brief', id: null } : null,
          })),
          next_step: null,
          can_skip: true,
        });
      case `${h}/brain-panel`:
      case `${h}/brain-panel/resolve`:
        if (method === 'POST') s.settled = true;
        return json({
          project_id: PID,
          project_name: 'Flat 4B',
          generated_at: T,
          audience: 'member',
          conflicts: s.settled
            ? []
            : [
                {
                  key: 'budget:1',
                  title: 'A quote is above your budget',
                  a: fact('a', 'Your budget: up to ₹5 lakh'),
                  b: fact('b', 'The quote: ₹7,00,000', 'calculated', 'quote'),
                  job_id: JOB,
                },
              ],
          can_resolve: true,
          sections: PANEL_SECTION_KEYS.map((key) => ({
            key,
            items: key === 'facts' ? [fact('f1', '3 bedrooms, open kitchen')] : [],
          })),
          remembered: { count: 2 },
        });
      case `${j}/estimates/draft/priced`:
        if (method === 'PUT') return json(doc('draft'));
        return json({
          job_id: JOB,
          job_title: 'Kitchen and living room',
          client_name: 'Priya',
          version: 1,
          saved: true,
          needs_reason: false,
          business_ready: true,
          gst_registered: true,
          body: {
            lines: [
              { ...blankDraftLine(A, 'Kitchen'), label: 'Base cabinets', rate_paise: 3_100_000 },
            ],
            payment_terms: '',
            gst_mode: 'exclusive',
            place_of_supply_state_code: '06',
            document_discount: null,
            round_to_rupee: true,
            valid_until: '2026-12-31',
            milestones: [],
          },
          fee_options: [],
          document: doc('draft'),
        });
      case `${j}/estimates/draft/fee-options`:
        return json(doc('draft'));
      case `${j}/estimates/draft/send`:
        s.sent = true;
        return json({});
      case '/pro/quote-profile':
        return json({ profile: null });
      case '/pro/rate-library':
        return json({ project_types: [] });
    }
    // Everything else (the shell's own reads) goes to the stub API.
    const res = await r.fetch({ url: `http://127.0.0.1:4100${u.pathname}${u.search}` });
    return r.fulfill({ response: res });
  });
  return s;
}

const noSideScroll = async (page: Page) =>
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
const shot = (page: Page, name: string, project: string) =>
  process.env.SHOTS_DIR
    ? page.screenshot({ path: `${process.env.SHOTS_DIR}/${name}-${project}.png`, fullPage: true })
    : Promise.resolve();

/** The top and bottom bars are sticky, so whatever sits under one at that scroll reads to axe as a
 *  small target. They are let go for the check; every rule still runs on every element. */
async function expectReadable(page: Page) {
  await page.evaluate(() => {
    for (const el of document.querySelectorAll<HTMLElement>('header, nav, div')) {
      if (getComputedStyle(el).position === 'sticky') el.style.position = 'static';
    }
  });
  await expectNoSeriousAxe(page);
}

test.beforeEach(async ({ context }) => {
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

test('a quote is accepted once with its fee option, and the job starts', async ({ page }, info) => {
  const s = await route(page);
  await page.goto(`${BASE}/projects/${PID}/jobs/${JOB}`);
  const accept = page.getByRole('button', { name: Q.accept });
  await expect(accept).toBeDisabled();
  await expect(page.getByTestId('quote-hold')).toContainText(Q.chooseOption);
  await expect(page.getByTestId('quote-view')).toContainText(Q.record);
  await expect(page.getByTestId('quote-view')).toContainText(Q.stagesDepend);
  await expect(page.getByTestId('quote-view')).not.toContainText('₹58,528');
  await expectReadable(page);
  await noSideScroll(page);
  await shot(page, 'quote', info.project.name);

  await page.getByRole('radio', { name: /Design and site/ }).check();
  await expect(page.getByTestId('quote-view')).toContainText('₹94,528');
  await accept.click();
  const sheet = page.getByRole('alertdialog').or(page.getByRole('dialog'));
  await expect(sheet).toContainText(Q.acceptBody);
  await expect(sheet).toContainText('Option: Design and site, ₹90,000');
  await expect(sheet.getByTestId('agreed-amounts')).toContainText(Q.toAgree('₹2,36,320'));
  await expect(sheet.getByTestId('agreed-amounts')).toContainText('₹1,41,792');
  await shot(page, 'accept', info.project.name);
  await sheet.getByRole('button', { name: Q.accept }).dblclick();

  await expect(page.getByTestId('job-started')).toContainText(J.agreed('₹2,36,320'));
  expect(s.calls.filter((c) => c.includes('/accept'))).toEqual([
    `POST /projects/${JOB}/estimates/1/accept {"version":1,"total_paise":14632000,"fee_option_id":"${B2}"}`,
  ]);
  await expect(page.getByTestId('milestone-detail')).toContainText('Carcasses fixed and level');
  await expectReadable(page);
  await noSideScroll(page);
  await shot(page, 'job-started', info.project.name);
  await page.getByRole('tab', { name: 'Documents' }).click();
  await expect(page.getByTestId('quote-view')).toContainText(Q.chosen);
  // QX-5: records only.
  await expect(page.getByRole('button', { name: /\bpay\b/i })).toHaveCount(0);
});

test('a job on no project asks for one, and the dates can be confirmed', async ({ page }, info) => {
  const s = await route(page);
  s.accepted = true;
  s.loose = true;
  await page.goto(`${BASE}/projects/${PID}/jobs/${JOB}`);
  const list = page.getByTestId('start-checklist');
  await expect(list).toContainText(J.linkFirst);
  await list
    .getByRole('button', { name: new RegExp(`^${J.linkChoose}`) })
    .first()
    .click();
  const form = page.getByTestId('link-project');
  await expect(form).toContainText(J.linkShows);
  await form.getByLabel(J.linkTitle).selectOption('new');
  await form.getByLabel(J.linkNewName).fill('Our flat');
  await expectReadable(page);
  await noSideScroll(page);
  await shot(page, 'job-link', info.project.name);
  await form.getByRole('button', { name: J.linkCreate }).click();
  await expect(form).toHaveCount(0);
  await expect(list).not.toContainText(J.linkFirst);
  expect(s.calls).toContain(
    `POST /projects/${JOB}/start-checklist/project {"home_project_id":"${PID}"}`,
  );
  await list.getByRole('button', { name: J.dates }).click();
  await expect(page.getByTestId('job-dates')).toContainText('4 Jan');
  await noSideScroll(page);
  await shot(page, 'job-dates', info.project.name);
});

test('two quotes are compared in words, with none called best', async ({ page }, info) => {
  await route(page);
  await page.goto(`${BASE}/projects/${PID}/quotes?job=${JOB}`);
  await page.getByRole('checkbox', { name: /Meera Iyer/ }).check();
  const table = page.getByTestId('quote-compare');
  await expect(table).toContainText('Rs 41,000 lower');
  await expect(table).toContainText(Q.noRoomInQuote);
  await expect(page.locator('main')).not.toContainText(/\bbest\b|recommend/i);
  await expectReadable(page);
  await noSideScroll(page);
  await shot(page, 'compare', info.project.name);
});

test('the project shows its steps, and the Brain asks for a decision', async ({ page }, info) => {
  const s = await route(page);
  await page.goto(`${BASE}/projects/${PID}`);
  const steps = page.getByTestId('project-journey');
  await expect(steps.getByRole('listitem')).toHaveCount(7);
  await expect(steps.locator('[aria-current=step]')).toContainText('Concept');
  await page.getByRole('button', { name: P.brain, exact: true }).click();
  const panel = page.getByTestId('brain-panel');
  await expect(panel).toContainText(P.conflict);
  await expect(panel).toContainText('Project provided');
  // Beside the page from 1024 pixels; in its place below that.
  if (info.project.name === 'desktop') await expect(page.getByTestId('people')).toBeVisible();
  else await expect(page.getByTestId('people')).toBeHidden();
  await expectReadable(page);
  await noSideScroll(page);
  await shot(page, 'brain', info.project.name);
  await panel.getByRole('button', { name: P.keepA }).click();
  await expect(panel).not.toContainText(P.conflict);
  expect(s.calls).toContain(
    `POST /home-projects/${PID}/brain-panel/resolve {"key":"budget:1","keep":"a"}`,
  );
});

test('the business details page is readable, empty and with a mistake shown', async ({
  page,
}, info) => {
  await route(page);
  await page.goto(`${BASE}/pro/quotes/details`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(B.details);
  await expect(page.getByLabel('Business name')).toBeVisible();
  await expectReadable(page);
  await noSideScroll(page);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Enter the business name.')).toBeVisible();
  await expectReadable(page);
  await shot(page, 'business-details', info.project.name);
});

test('the professional fixes what is open and sends the quote', async ({ page }, info) => {
  const s = await route(page);
  await page.goto(`${BASE}/pro/quotes/${JOB}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Quote for Priya');
  await page.getByRole('button', { name: B.addLine }).click();
  await page.getByRole('button', { name: B.send }).click();
  const issues = page.getByTestId('quote-issues');
  await expect(issues).toContainText('Give this item a name.');
  expect(s.sent).toBe(false);
  await shot(page, 'builder', info.project.name);
  await issues.getByRole('button', { name: /Give this item a name/ }).click();
  await page.keyboard.type('Loft');
  await page.getByLabel('Rate in rupees').last().fill('1250');
  await expect(page.getByTestId('save-state')).toHaveText(B.saved);
  await expectReadable(page);
  await noSideScroll(page);
  await page.getByRole('button', { name: B.send }).click();
  const sure = page.getByRole('dialog');
  await expect(sure).toContainText('cannot be changed');
  await sure.getByRole('button', { name: B.send }).click();
  await expect(page.getByTestId('quote-sent')).toContainText('QT/2026-27/0004');
  await expect(page.getByRole('button', { name: B.whatsapp })).toBeVisible();
});
