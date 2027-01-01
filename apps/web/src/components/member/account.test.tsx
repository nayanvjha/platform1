// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** UX-08 FR-5: web Account against the member API mocked (TEST FIXTURES only). */
type Init = { method?: string; body?: unknown };
const memberFetch = vi.fn<(path: string, schema: unknown, init?: Init) => Promise<unknown>>();
vi.mock('@/lib/member-api', () => ({
  memberFetch: (path: string, schema: unknown, init?: Init) => memberFetch(path, schema, init),
}));
let roles = ['homeowner'];
vi.mock('@/components/plan-studio/account/member-client', () => ({
  readMember: () =>
    Promise.resolve({
      kind: 'signed_in',
      me: { name: 'Asha Rao', phone_last2: '01', active_role: roles[0], roles },
    }),
  listSessions: () => Promise.resolve({ ok: true, data: { items: [] } }),
  revokeSession: vi.fn(),
  signOut: vi.fn(),
  signOutEverywhere: vi.fn(),
}));

const { NotificationChoices, TatvaAiConsent, TatvaAiUsage } = await import('./AccountSettings');
const { MemberAccount } = await import('./MemberAccount');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  memberFetch.mockReset();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const render = (ui: ReactElement) => act(() => Promise.resolve(root.render(ui)));
const ok = (data: unknown) => Promise.resolve({ ok: true, status: 200, data });
const no = () => Promise.resolve({ ok: false, status: 500 });
const group = (name: string, locked: boolean, enabled = true) => ({
  group: name,
  channel: 'push',
  enabled,
  locked,
});
const prefs = (messages: boolean) => ({
  groups: [group('messages', false, messages), group('security', true)],
  push_available: true,
  device: null,
  email: null,
  sms: null,
});

describe('notification choices', () => {
  it('saves a choice and lists the locked ones without a switch', async () => {
    memberFetch.mockImplementation((_p, _s, init) => ok(prefs(init?.method !== 'PUT')));
    await render(<NotificationChoices professional={false} />);
    const boxes = host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    expect(boxes).toHaveLength(1);
    expect(host.textContent).toContain('Always on: sign-in and security.');
    await act(() => Promise.resolve(boxes[0]!.click()));
    expect(memberFetch.mock.calls.at(-1)![2]).toEqual({
      method: 'PUT',
      body: { groups: [{ group: 'messages', enabled: false }] },
    });
    expect(boxes[0]!.checked).toBe(false);
    expect(host.textContent).toContain('Saved');
  });

  it('keeps the old choice and says so when the save fails', async () => {
    memberFetch.mockImplementation((_p, _s, init) =>
      init?.method === 'PUT' ? no() : ok(prefs(true)),
    );
    await render(<NotificationChoices professional={false} />);
    const box = host.querySelector<HTMLInputElement>('input')!;
    await act(() => Promise.resolve(box.click()));
    expect(box.checked).toBe(true);
    expect(host.textContent).toContain("We couldn't save that change.");
  });
});

describe('Tatva AI usage', () => {
  it('shows what is left, or that usage comes once Tatva AI is on', async () => {
    memberFetch.mockImplementation(() => ok({ enabled: true, available: 12, held: 2 }));
    await render(<TatvaAiUsage />);
    expect(host.textContent).toContain('12 credits ready to use. 2 held by runs still going.');
    act(() => root.unmount());
    root = createRoot(host);
    memberFetch.mockImplementation(() => ok({ enabled: false, available: 0, held: 0 }));
    await render(<TatvaAiUsage />);
    expect(host.textContent).toContain('Usage appears here once Tatva AI is on.');
  });
});

describe('Tatva AI processing (UX-08 FR-5)', () => {
  const NOTICE = '00000000-0000-4000-8000-0000000000a1';
  const status = (given: string | null) => ({
    consent: { required: !given, given_at: given, notice_id: NOTICE, notice_version: '1' },
  });
  let given: string | null;
  const button = (name: string) =>
    [...host.querySelectorAll('button')].find((b) => b.textContent === name);
  const press = (name: string) => act(() => Promise.resolve(button(name)!.click()));
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    given = '2026-12-10T06:00:00.000Z';
    memberFetch.mockImplementation((path, _s, init) => {
      if (path === '/ai/status') return ok(status(given));
      if (!init) return no();
      const action = (init.body as { action: string }).action;
      given = action === 'given' ? '2026-12-27T06:00:00.000Z' : null;
      return ok({});
    });
  });

  it('is turned off after one question, and on again after what is sent is said', async () => {
    await render(<TatvaAiConsent />);
    expect(host.textContent).toContain('Tatva AI processing is on since 10 Dec 2026.');
    await press('Turn off Tatva AI processing');
    expect(host.querySelector('dialog[open]')!.getAttribute('role')).toBe('alertdialog');
    await press('Turn off');
    const sent = () => memberFetch.mock.calls.filter(([p]) => p === '/me/consents').at(-1)![2];
    expect(sent()).toMatchObject({
      method: 'POST',
      body: {
        action: 'withdrawn',
        consents: [{ notice_id: NOTICE, purposes: ['ai_processing'] }],
      },
    });
    expect(host.textContent).toContain('Tatva AI processing is off.');
    await press('Turn on');
    expect(host.querySelector('dialog[open]')!.textContent).toContain('What is sent');
    await press('Agree and continue');
    expect(sent()!.body).toMatchObject({ action: 'given' });
    expect(host.textContent).toContain('on since 27 Dec 2026.');
  });

  it('stays on, and says so, when the change does not go through', async () => {
    memberFetch.mockImplementation((path) => (path === '/ai/status' ? ok(status(given)) : no()));
    await render(<TatvaAiConsent />);
    await press('Turn off Tatva AI processing');
    await press('Turn off');
    expect(host.querySelector('dialog [role="alert"]')!.textContent).toContain(
      "We couldn't save your choice.",
    );
    expect(host.textContent).toContain('is on since');
  });

  it('is not drawn while Tatva AI is off', async () => {
    memberFetch.mockImplementation(() => Promise.resolve({ ok: false, status: 404 }));
    await render(<TatvaAiConsent />);
    expect(host.textContent).toBe('');
  });

  it('and what each run used is one press away while the allowance is on', async () => {
    const link = () => host.querySelector('a[href="/studio/ai/usage"]');
    await render(<MemberAccount />);
    expect(host.querySelector('[data-testid="ai-consent"]')).toBeTruthy();
    expect(link()).toBeNull();
    await render(<MemberAccount aiRuns />);
    expect(link()?.textContent).toBe('Your designs with Tatva AI');
  });
});

describe('interests, goals and taste', () => {
  const hrefs = () => [...host.querySelectorAll('a')].map((a) => a.getAttribute('href'));
  beforeEach(() => void memberFetch.mockImplementation(() => no()));
  afterEach(() => void (roles = ['homeowner']));

  it('are linked while their switches are on, the goals for a homeowner only', async () => {
    await render(<MemberAccount />);
    expect(hrefs()).not.toContain('/account/interests');
    expect(hrefs()).not.toContain('/account/taste');
    await render(<MemberAccount interests taste />);
    expect(host.querySelector('a[href="/account/interests"]')!.textContent).toBe(
      'Change my interests and goals',
    );
    expect(hrefs()).toContain('/account/taste');
  });

  it('a professional sees All jobs (UX-07 FR-8), a homeowner does not', async () => {
    await render(<MemberAccount jobs />);
    expect(hrefs()).not.toContain('/account/jobs');
    roles = ['professional'];
    await render(<MemberAccount key="pro" jobs />);
    expect(hrefs()).toContain('/account/jobs');
  });

  it('a professional has a taste but no home goals', async () => {
    roles = ['professional'];
    await render(<MemberAccount interests taste />);
    expect(hrefs()).not.toContain('/account/interests');
    expect(hrefs()).toContain('/account/taste');
  });
});

describe('the side list', () => {
  it('marks Profile, then the section in the address', async () => {
    memberFetch.mockImplementation(() => no());
    await render(<MemberAccount />);
    const current = () => host.querySelector('nav [aria-current]')?.textContent;
    expect(current()).toBe('Profile');
    await act(async () => {
      window.location.hash = '#privacy';
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(current()).toBe('Privacy');
    window.location.hash = '';
  });
});

describe('a professional portfolio (HZ-04)', () => {
  it('links to the import and the requests only while each is on', async () => {
    memberFetch.mockImplementation(() => no());
    const hrefs = () => [...host.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    await render(<MemberAccount />);
    expect(hrefs().some((h) => h?.includes('portfolio'))).toBe(false);
    await render(<MemberAccount portfolioImport portfolioRequests />);
    expect(hrefs()).not.toContain('/account/portfolio-import');
    expect(hrefs()).toContain('/account/portfolio-requests');
    // The import is a professional's own tool.
    roles = ['homeowner', 'professional'];
    await render(<MemberAccount key="pro" portfolioImport />);
    expect(hrefs()).toContain('/account/portfolio-import');
    roles = ['homeowner'];
  });
});

describe('an account with both sides', () => {
  afterEach(() => void (roles = ['homeowner']));
  const button = () => host.querySelector<HTMLButtonElement>('[data-testid="role-switch"] button');

  it('shows which side is in use, switches on a press, and says so when it could not', async () => {
    memberFetch.mockImplementation(() => no());
    await render(<MemberAccount />);
    expect(button()).toBeNull();
    roles = ['homeowner', 'professional'];
    await render(<MemberAccount key="both" />);
    expect(host.textContent).toContain('Viewing as Homeowner');
    expect(button()?.textContent).toBe('Switch to professional');
    await act(async () => {
      button()?.click();
      await Promise.resolve();
    });
    expect(memberFetch).toHaveBeenCalledWith('/me/active-role', expect.anything(), {
      method: 'PATCH',
      body: { role: 'professional' },
    });
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("couldn't switch");
  });
});

describe('working with Tatva as a professional (HZ-01 FR-6)', () => {
  const link = () => host.querySelector('a[href="/professionals/register"]');
  beforeEach(() => void memberFetch.mockImplementation(() => no()));
  afterEach(() => void (roles = ['homeowner']));

  it('is offered to a homeowner while web registration is on', async () => {
    await render(<MemberAccount />);
    expect(link()).toBeNull();
    await render(<MemberAccount proRegistration />);
    expect(link()?.textContent).toBe('Work with Tatva as a professional');
  });

  it('is not offered to somebody who already has the professional side', async () => {
    roles = ['homeowner', 'professional'];
    await render(<MemberAccount proRegistration />);
    expect(link()).toBeNull();
  });
});

describe('decisions about my content (PT-10)', () => {
  it('is linked only while the switch is on', async () => {
    memberFetch.mockImplementation(() => no());
    const link = () => host.querySelector('a[href="/account/decisions"]');
    await render(<MemberAccount />);
    expect(link()).toBeNull();
    await render(<MemberAccount decisions />);
    expect(link()?.textContent).toBe('Decisions about your content');
  });
});

describe('a small screen', () => {
  it('opens Profile only, and the others on their heads', async () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    memberFetch.mockImplementation(() => no());
    await render(<MemberAccount />);
    const head = (name: string) =>
      [...host.querySelectorAll<HTMLButtonElement>('h2 button')].find(
        (b) => b.textContent === name,
      )!;
    expect(head('Profile').getAttribute('aria-expanded')).toBe('true');
    expect(head('Privacy').getAttribute('aria-expanded')).toBe('false');
    const body = host.querySelector<HTMLElement>('#privacy-body')!;
    expect(body.hidden).toBe(true);
    await act(() => Promise.resolve(head('Privacy').click()));
    expect(body.hidden).toBe(false);
    expect(body.textContent).toContain('in the Tatva app');
  });
});
