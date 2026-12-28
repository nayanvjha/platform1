// @vitest-environment jsdom
import {
  formatInr,
  JOB_START_WORDS,
  JOURNEY_STAGE_KEYS,
  PANEL_SECTION_KEYS,
  PANEL_WORDS,
  QUOTE_WORDS,
  START_CHECKLIST_KEYS,
  START_CHECKLIST_LABEL,
  type JobQuoteCompare,
} from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { activityLine, photosProblem, refWebHref } from '@/lib/job-hub';
import { siteFeaturesFrom } from '@/lib/site-features';

/** INT-05 to INT-07 on the web. Every name and figure is a TEST FIXTURE. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// jsdom has no modal dialogs.
Object.assign(HTMLDialogElement.prototype, {
  showModal(this: HTMLDialogElement) {
    this.open = true;
  },
  close(this: HTMLDialogElement) {
    this.open = false;
  },
});

type Init = { method?: string; body?: unknown };
const memberFetch = vi.fn<(path: string, schema: unknown, init?: Init) => Promise<unknown>>();
vi.mock('@/lib/member-api', () => ({
  memberFetch: (path: string, schema: unknown, init?: Init) => memberFetch(path, schema, init),
}));
const { JobDecisions } = await import('./JobDecisions');
const { CompareTable, QuoteCompare } = await import('./QuoteCompare');
const { BrainPanel } = await import('./BrainPanel');
const { ProjectJourney } = await import('./ProjectJourney');

const HOME = '00000000-0000-4000-8000-00000000c010';
const JOB = '00000000-0000-4000-8000-00000000c021';
const A = '00000000-0000-4000-8000-00000000c0a1';
const B = '00000000-0000-4000-8000-00000000c0b1';
const m = (n: number) => ({ paise: n * 100, display: `₹${n.toLocaleString('en-IN')}` });
const ok = (data: unknown) => ({ ok: true, status: 200, data });
const no = (status: number, code = 'X', reason?: string) => ({
  ok: false,
  status,
  code,
  details: reason ? { reason } : {},
});

const quote = {
  title: 'Quotation',
  version: 1,
  status: 'sent',
  quote_number: 'QT/2026-27/0004',
  sent_on: '2026-12-01',
  valid_until: '2026-12-31',
  expired: false,
  business: null,
  business_note: null,
  professional_verified: true,
  rooms: [
    {
      room: 'Living room',
      total: m(1000),
      lines: [
        {
          line_id: A,
          kind: 'item',
          label: 'Sofa',
          description: null,
          unit: 'nos',
          quantity: 2,
          rate: m(500),
          discount: m(0),
          amount: m(1000),
          tax_rate_percent: 18,
        },
      ],
    },
  ],
  totals: { subtotal: m(1000), discount: m(0), tax: m(180), round_off: m(0), total: m(1180) },
  tax_rows: [],
  fee_options: [
    [A, 'Design only', 50],
    [B, 'Design and site', 90],
  ].map(([fee_option_id, title, n]) => ({
    fee_option_id,
    title,
    scope: '',
    deliverables: '',
    exclusions: '',
    fee: m(n as number),
    tax: m(0),
    total: m(n as number),
    agreed: m(1180 + (n as number)),
    stages: [m(1180 + (n as number))],
  })),
  milestones: [{ title: 'Start', amount: m(1180), planned_date: '2027-01-04', percent: 100 }],
  amount_in_words: '',
  payment_terms: '',
  terms: '',
};
const checklist = {
  job_id: JOB,
  home_project_id: HOME,
  quote_number: 'QT/2026-27/0004',
  version: 1,
  total: m(1270),
  option: { title: 'Design and site', total: m(90) },
  unstaged: m(5),
  people: [{ name: 'Priya', role: 'you' }],
  items: START_CHECKLIST_KEYS.map((key, i) => ({
    key,
    label: START_CHECKLIST_LABEL[key],
    done: i === 0,
  })),
  show: true,
};

let doc: unknown;
let accepted = false;
let host: HTMLDivElement;
let root: Root;
const project = () => ({
  id: JOB,
  conversation_id: 'chat-1',
  title: 'Kitchen',
  professional_name: 'Ankit Sharma',
  homeowner: { display_name: 'Priya', is_former_member: false },
  current_estimate: { version: 1, status: accepted ? 'accepted' : 'sent', total_paise: 118000 },
  accepted_estimate_version: accepted ? 1 : null,
  frozen: false,
  my_side: 'homeowner',
});
beforeEach(() => {
  doc = ok(quote);
  accepted = false;
  memberFetch.mockReset();
  memberFetch.mockImplementation((path, _s, init) => {
    if (init?.method === 'POST') {
      if (path.endsWith('/accept')) accepted = true;
      return Promise.resolve(ok(checklist));
    }
    if (path === `/projects/${JOB}`) return Promise.resolve(ok(project()));
    if (path.endsWith('/document')) return Promise.resolve(doc);
    if (path.endsWith('/start-checklist')) return Promise.resolve(ok(checklist));
    if (path.endsWith('/staleness')) return Promise.resolve(ok({ stale: false }));
    if (path.endsWith('/milestones') || path.endsWith('/issues') || path.endsWith('/estimates'))
      return Promise.resolve(ok({ data: [] }));
    return Promise.resolve(no(404));
  });
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const button = (name: string, within = '') =>
  [...host.querySelectorAll<HTMLButtonElement>(`${within} button`)].find(
    (b) => (b.getAttribute('aria-label') ?? b.textContent) === name,
  );
const press = async (el: HTMLElement | undefined | null) => {
  act(() => el!.click());
  await settle();
};
const posts = () => memberFetch.mock.calls.filter(([, , i]) => i?.method === 'POST');
const draw = async (props: object = { quotes: true, compare: true, jobStart: true }) => {
  act(() => root.render(<JobDecisions projectId={HOME} jobId={JOB} {...props} />));
  await settle();
};

describe('a quote on the job page (INT-05)', () => {
  it('says in plain words that an option is needed when the server refuses without one', async () => {
    await draw();
    await press(host.querySelector<HTMLInputElement>(`input[value="${B}"]`));
    await press(button(QUOTE_WORDS.accept, '[data-testid=decision-estimate]'));
    memberFetch.mockResolvedValueOnce({
      ok: false,
      status: 400,
      code: 'VALIDATION_FAILED',
      details: { issues: [{ path: '$.fee_option_id', rule: 'fee_option_required' }] },
    });
    await press(button(QUOTE_WORDS.accept, 'dialog[open]'));
    expect(host.querySelector('dialog[open]')!.textContent).toContain(
      QUOTE_WORDS.refused.fee_option_required,
    );
  });

  it('says what is in no stage, and names an option its stages do not fit', async () => {
    const stages = [m(1250)];
    doc = ok({
      ...quote,
      fee_options: quote.fee_options.map((o) => ({ ...o, stages })),
      milestones: [{ title: 'Start', amount: m(1250), planned_date: '2027-01-04' }],
    });
    await draw();
    await press(host.querySelector<HTMLInputElement>(`input[value="${B}"]`));
    const rest = QUOTE_WORDS.unstaged(formatInr(2_000));
    expect(host.querySelector('[data-testid=quote-view]')!.textContent).toContain(rest);
    await press(button(QUOTE_WORDS.accept, '[data-testid=decision-estimate]'));
    expect(host.querySelector('[data-testid=agreed-amounts]')!.textContent).toContain(rest);
    await press(host.querySelector<HTMLInputElement>(`input[value="${A}"]`));
    const over = QUOTE_WORDS.stagesOverAccept('Design only');
    expect(host.querySelector('[data-testid=agreed-amounts]')!.textContent).toContain(over);
    memberFetch.mockResolvedValueOnce(no(409, 'PROJECT_STATE', 'stages_over_option'));
    await press(button(QUOTE_WORDS.accept, 'dialog[open]'));
    expect(host.querySelector('dialog[open]')!.textContent.split(over)).toHaveLength(3);
  });

  it('is accepted only with a fee option chosen, and sends that option', async () => {
    await draw();
    const accept = () => button(QUOTE_WORDS.accept, '[data-testid=decision-estimate]')!;
    expect(accept().disabled).toBe(true);
    expect(host.querySelector('#quote-hold')?.textContent).toContain(QUOTE_WORDS.chooseOption);
    expect(host.textContent).toContain('Living room, total ₹1,000');
    // No stage amount is shown as settled before an option is chosen.
    const view = () => host.querySelector('[data-testid=quote-view]')!.textContent;
    expect(view()).toContain(QUOTE_WORDS.stagesDepend);
    expect(view()).toContain('100%');
    await press(host.querySelector<HTMLInputElement>(`input[value="${B}"]`));
    expect(view()).not.toContain(QUOTE_WORDS.stagesDepend);
    expect(view()).toContain(QUOTE_WORDS.toAgree('₹1,270'));
    expect(accept().disabled).toBe(false);
    expect(host.textContent).toContain('Amounts for Design and site');
    await press(accept());
    const sheet = host.querySelector('dialog[open]')!;
    expect(sheet.textContent).toContain(QUOTE_WORDS.acceptBody);
    expect(sheet.textContent).toContain('Option: Design and site, ₹90');
    expect(sheet.querySelector('[data-testid=agreed-amounts]')?.textContent).toBe(
      `${QUOTE_WORDS.toAgree('₹1,270')} ${QUOTE_WORDS.agreedParts('₹1,180', 'Design and site', '₹90')}Start₹1,270`,
    );
    await press(button(QUOTE_WORDS.accept, 'dialog[open]'));
    expect(posts()[0]![0]).toBe(`/projects/${JOB}/estimates/1/accept`);
    expect(posts()[0]![2]!.body).toEqual({ version: 1, total_paise: 118000, fee_option_id: B });
    // The accepted quote starts the job.
    expect(host.querySelector('[data-testid=job-started]')?.textContent).toContain(
      JOB_START_WORDS.agreed('₹1,270'),
    );
    expect(host.querySelectorAll('[role=tab]').length).toBeGreaterThanOrEqual(4);
  });

  it('holds an expired quote and one that could not be read', async () => {
    doc = ok({ ...quote, expired: true });
    await draw();
    expect(button(QUOTE_WORDS.accept)!.disabled).toBe(true);
    expect(host.querySelector('#quote-hold')?.textContent).toContain(
      QUOTE_WORDS.expiredAsk('Ankit Sharma'),
    );
    doc = no(500);
    act(() => root.render(null));
    await draw();
    expect(button(QUOTE_WORDS.accept)!.disabled).toBe(true);
    expect(host.querySelector('#quote-hold')?.textContent).toContain(QUOTE_WORDS.loadFailed);
  });

  it('is the page it was while the switches are off', async () => {
    await draw({});
    expect(memberFetch.mock.calls.some(([p]) => p.endsWith('/document'))).toBe(false);
    expect(host.querySelector('[data-testid=quote-view]')).toBeNull();
    expect(button('Accept quote')!.disabled).toBe(false);
  });

  it('compares in words and never names a best one', () => {
    const job = (id: string, name: string, n: number, difference: string | null) => ({
      job_id: id,
      professional_name: name,
      quote_number: null,
      version: 1,
      total: m(n),
      tax: m(0),
      discount: m(0),
      valid_until: null,
      expired: false,
      difference,
      fee_options: [],
    });
    const data = {
      jobs: [job(A, 'Ankit', 100, null), job(B, 'Meera', 140, '₹40 more than Ankit')],
      rooms: [{ room: 'Bath', totals: [m(100), null], differences: [null, null] }],
    } as unknown as JobQuoteCompare;
    act(() => root.render(<CompareTable data={data} projectId={HOME} />));
    expect(host.textContent).toContain('₹40 more than Ankit');
    expect(host.textContent).toContain(QUOTE_WORDS.noRoomInQuote);
    expect(host.textContent).not.toMatch(/\bbest\b|recommend/i);
    expect(host.querySelectorAll('th[scope=col]').length).toBe(2);
  });

  it.each([404, 500])('answered %i, it offers a retry only when one can help', async (status) => {
    const jobs = ['Ankit', 'Meera'].map((name, i) => ({
      id: `job-${i}`,
      title: 'Kitchen',
      status: 'proposed',
      professional_name: name,
    }));
    memberFetch.mockImplementation((path) =>
      Promise.resolve(path.endsWith('/jobs') ? ok({ data: jobs }) : no(status)),
    );
    act(() => root.render(<QuoteCompare projectId={HOME} first="job-0" />));
    await settle();
    await press(host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[1]);
    const theirs = status === 404;
    expect(host.textContent.includes(QUOTE_WORDS.compareNotYours)).toBe(theirs);
    expect(!!button('Retry')).toBe(!theirs);
  });
});

describe('the job page (INT-06)', () => {
  it('shows the first things to do and saves a visit note as a step', async () => {
    accepted = true;
    await draw();
    expect(host.querySelector('[data-testid=job-started]')!.textContent).toContain(
      QUOTE_WORDS.unstaged('₹5'),
    );
    const list = host.querySelector('[data-testid=start-checklist]')!;
    expect(list.textContent).toContain(JOB_START_WORDS.progress(1, 4));
    await press(button(JOB_START_WORDS.note));
    const box = host.querySelector<HTMLTextAreaElement>('#visit-note')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        box,
        'Tower B, gate 2',
      );
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await press(button(JOB_START_WORDS.noteSave));
    expect(posts()[0]![0]).toBe(`/home-projects/${HOME}/steps`);
    expect(posts()[0]![2]!.body).toEqual({ title: 'Site visit: Tower B, gate 2' });
  });

  it('asks which project a loose job is on, and says what that shows (fault 28)', async () => {
    accepted = true;
    const usual = memberFetch.getMockImplementation()!;
    memberFetch.mockImplementation((path, s, init) => {
      if (init?.method !== 'POST' && path.endsWith('/start-checklist'))
        return Promise.resolve(ok({ ...checklist, home_project_id: null }));
      if (init?.method !== 'POST' && path.startsWith('/home-projects?'))
        return Promise.resolve(
          ok({
            items: [
              { id: HOME, name: 'Our flat', plan_count: 1, updated_at: '2026-12-12T05:00:00Z' },
            ],
            next_cursor: null,
          }),
        );
      return usual(path, s, init);
    });
    await draw();
    expect(host.querySelector('[data-testid=start-checklist]')!.textContent).toContain(
      JOB_START_WORDS.linkFirst,
    );
    await press(button(`${JOB_START_WORDS.linkChoose}: ${START_CHECKLIST_LABEL.invite_family}`));
    const form = host.querySelector('[data-testid=link-project]')!;
    expect(form.textContent).toContain(JOB_START_WORDS.linkShows);
    expect(button(JOB_START_WORDS.linkSave)!.disabled).toBe(true);
    const choice = host.querySelector<HTMLSelectElement>('#link-choice')!;
    expect(choice.value).toBe('');
    expect(choice.textContent).toContain('Our flat (1 plan, changed 12 Dec 2026)');
    act(() => {
      choice.value = HOME;
      choice.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await press(button(JOB_START_WORDS.linkSave));
    expect(posts()[0]![0]).toBe(`/projects/${JOB}/start-checklist/project`);
    expect(posts()[0]![2]!.body).toEqual({ home_project_id: HOME });
    expect(host.querySelector('[data-testid=link-project]')).toBeNull();
  });

  it('the homeowner confirms the milestone dates, or asks in the chat (fault 31)', async () => {
    accepted = true;
    const usual = memberFetch.getMockImplementation()!;
    let failed = false;
    memberFetch.mockImplementation((path, s, init) => {
      if (init?.method !== 'POST' && path.endsWith('/start-checklist'))
        return Promise.resolve(
          ok({ ...checklist, items: checklist.items.map((i) => ({ ...i, done: false })) }),
        );
      if (init?.method !== 'POST' && path.endsWith('/milestones'))
        return Promise.resolve(
          failed
            ? { ok: false, status: 500, code: 'INTERNAL' }
            : ok({
                data: [{ id: 'm1', title: 'Advance', due_date: '2027-01-05', status: 'planned' }],
              }),
        );
      return usual(path, s, init);
    });
    await draw();
    await press(button(JOB_START_WORDS.dates));
    const part = host.querySelector('[data-testid=job-dates]')!;
    expect(part.textContent).toContain('Advance');
    expect(part.querySelector('a')!.getAttribute('href')).toBe('/messages/chat-1');
    await press(button(JOB_START_WORDS.datesConfirm));
    expect(posts()[0]![0]).toBe(`/projects/${JOB}/start-checklist/dates`);
    expect(host.querySelector('[data-testid=job-dates]')).toBeNull();
    // Milestones that could not be read are never called "none".
    failed = true;
    act(() => root.unmount());
    root = createRoot(host);
    await draw();
    expect(host.textContent).not.toContain(JOB_START_WORDS.datesNone);
    expect(
      [...host.querySelectorAll('button')].some((b) => b.textContent === JOB_START_WORDS.dates),
    ).toBe(false);
  });

  it('refuses eleven photos, a large one and a wrong kind before anything is sent', () => {
    const f = (size = 10, type = 'image/jpeg') => ({ name: 'a.jpg', size, type });
    expect(photosProblem(Array.from({ length: 10 }, () => f(10 * 1024 * 1024)))).toBeNull();
    expect(photosProblem(Array.from({ length: 11 }, () => f()))).toContain('10');
    expect(photosProblem([f(10 * 1024 * 1024 + 1)])).toContain('10 MB');
    expect(photosProblem([f(10, 'application/pdf')])).toContain('not a JPEG');
  });

  it('says the weekly line comes from the job records', () => {
    expect(activityLine({ kind: 'project_updated', actor: null, summary: '1 of 2' } as never)).toBe(
      'From your job records: 1 of 2',
    );
  });
});

describe('the project page (INT-07)', () => {
  const fact = (n: number, text = `Fact ${n}`) => ({
    key: `f${n}`,
    text,
    detail: null,
    evidence: 'project_provided',
    source: { label: 'From your brief', ref: { kind: 'brief', id: null } },
  });
  const panel = (canResolve: boolean) => ({
    project_id: HOME,
    project_name: 'Our flat',
    generated_at: '2026-12-23T04:35:00.000Z',
    audience: 'member',
    conflicts: [
      { key: 'k1', title: 'A quote is above your budget', a: fact(8), b: fact(9), job_id: JOB },
    ],
    can_resolve: canResolve,
    sections: PANEL_SECTION_KEYS.map((key) => ({
      key,
      items: key === 'facts' ? [1, 2, 3, 4, 5, 6].map((n) => fact(n)) : [],
    })),
    remembered: null,
  });
  const show = async (canResolve: boolean) => {
    memberFetch.mockImplementation(() => Promise.resolve(ok(panel(canResolve))));
    act(() =>
      root.render(
        <BrainPanel projectId={HOME} thread={false} onFollow={() => {}} onClose={() => {}} />,
      ),
    );
    await settle();
  };

  it('shows five facts, then all, and lets only the owner settle a conflict', async () => {
    await show(true);
    expect(host.textContent).not.toContain('Fact 6');
    await press(button(`${PANEL_WORDS.showAll(6)}: Facts`));
    expect(host.textContent).toContain('Fact 6');
    await press(button(PANEL_WORDS.keepB));
    expect(posts()[0]![2]!.body).toEqual({ key: 'k1', keep: 'b' });
    act(() => root.render(null));
    await show(false);
    expect(button(PANEL_WORDS.keepA)).toBeUndefined();
  });

  it('"Tatva remembers" opens the designs where the lines are kept (FR-4)', async () => {
    const remembered = (count: number) => ({ ...panel(true), remembered: { count } });
    memberFetch.mockImplementation(() => Promise.resolve(ok(remembered(2))));
    const followed: string[] = [];
    const draw = () =>
      root.render(
        <BrainPanel
          projectId={HOME}
          thread={false}
          onFollow={(href) => followed.push(href)}
          onClose={() => {}}
        />,
      );
    act(draw);
    await settle();
    const link = [...host.querySelectorAll('a')].find(
      (a) => a.textContent === PANEL_WORDS.remembers(2),
    )!;
    expect(link.getAttribute('href')).toBe('/studio/ai/workspace');
    link.addEventListener('click', (e) => e.preventDefault());
    act(() => link.click());
    expect(followed).toEqual(['/studio/ai/workspace']);
    // Nothing remembered: no line and no link.
    act(() => root.render(null));
    memberFetch.mockImplementation(() => Promise.resolve(ok(remembered(0))));
    act(draw);
    await settle();
    expect(host.textContent).not.toContain('Tatva remembers');
  });

  it('names each step, marks the current one and links to its record', async () => {
    const stages = JOURNEY_STAGE_KEYS.map((key, i) => ({
      key,
      state: i === 0 ? 'done' : i === 1 ? 'current' : 'todo',
      counts: i === 0 ? ['5 saved ideas'] : [],
      link: i === 0 ? { kind: 'ideas', id: null } : null,
    }));
    memberFetch.mockImplementation(() =>
      Promise.resolve(ok({ project_id: HOME, stages, next_step: null, can_skip: true })),
    );
    act(() => root.render(<ProjectJourney projectId={HOME} refresh={0} />));
    await settle();
    expect(host.querySelectorAll('li').length).toBe(7);
    expect(host.querySelector('[aria-current=step]')?.textContent).toContain('Brief');
    expect(host.querySelector('a')?.getAttribute('aria-label')).toBe('Step 1 of 7, Ideas, done');
    await press(button('Mark Brief as not needed'));
    expect(posts()[0]![0]).toBe(`/home-projects/${HOME}/journey/stages/brief/skip`);
  });

  it('opens a job on its own page', () => {
    expect(refWebHref({ kind: 'quote', id: JOB }, HOME)).toBe(`/projects/${HOME}/jobs/${JOB}`);
    expect(refWebHref({ kind: 'memory', id: null }, HOME)).toBe('/studio/ai/workspace');
  });
});

it('reads the switches only with the project spine and sign-in on', () => {
  const on = { state: 'on', missing: [] };
  const flags = {
    flags: {
      project_spine: on,
      quotation_studio: on,
      mvx_quote_compare: on,
      mvx_job_start: on,
      mvx_brain_panel: on,
    },
  } as never;
  const f = siteFeaturesFrom(flags, { WEB_MEMBER_SIGNIN: 'on' });
  expect([f.quoteDocument, f.quoteCompare, f.jobStart, f.brainPanel]).toEqual([
    true,
    true,
    true,
    true,
  ]);
  const off = siteFeaturesFrom(flags, {});
  expect('quoteDocument' in off || 'jobStart' in off || 'brainPanel' in off).toBe(false);
});
