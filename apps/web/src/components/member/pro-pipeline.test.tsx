// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { siteFeaturesFrom } from '@/lib/site-features';

/** HZ-10 FR-7: the web board. Every name and figure is a TEST FIXTURE. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Reply = { ok: boolean; status: number; data?: unknown; code?: string; details?: object };
const memberFetch = vi.fn<(path: string, schema: unknown, init?: object) => Promise<Reply>>();
vi.mock('@/lib/member-api', () => ({
  memberFetch: (path: string, schema: unknown, init?: object) => memberFetch(path, schema, init),
}));

const { ProPipeline } = await import('./ProPipeline');

const ID = '00000000-0000-4000-8000-0000000000a1';
const lead = {
  conversation_id: ID,
  stage: 'new',
  manual: false,
  homeowner_first_name: 'Asha',
  reply_due: true,
  request: null,
  note: null,
  lost_reason: null,
  consultation: null,
};
const counts = {
  new: 1,
  contacted: 0,
  site_visit: 0,
  quote_sent: 0,
  negotiating: 0,
  won: 0,
  lost: 0,
};
const metrics = {
  median_first_reply_s: null,
  reply_sample: 1,
  reply_window_days: 90,
  reply_rate_percent: null,
  reply_rate_sample: 1,
  rate_window_days: 30,
  requests_received_30d: 1,
  jobs_won_90d: 0,
  min_sample: 10,
  note: 'These numbers help clients choose.',
};

let host: HTMLDivElement;
let root: Root;
const show = async () => {
  await act(async () => {
    root.render(<ProPipeline />);
    await Promise.resolve();
  });
};

beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  memberFetch.mockReset();
  memberFetch.mockImplementation((path) =>
    Promise.resolve(
      path.endsWith('/completeness')
        ? { ok: false, status: 404 }
        : {
            ok: true,
            status: 200,
            data: path.endsWith('/metrics') ? metrics : { counts, leads: [lead], reply_due: 1 },
          },
    ),
  );
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('the web leads board', () => {
  it('has a column per stage with its count, Reply due and numbers with their basis', async () => {
    await show();
    expect(host.querySelectorAll('section[aria-label]')).toHaveLength(7);
    expect(host.querySelector('section[aria-label="New, 1"]')?.textContent).toContain('Reply due');
    expect(host.textContent).toContain(
      'Typical first reply, last 90 days: Not enough requests yet (needs 10), 1 so far',
    );
  });

  it('moves a lead by hand', async () => {
    await show();
    const select = host.querySelector('select')!;
    await act(async () => {
      select.value = 'site_visit';
      select.dispatchEvent(new Event('change', { bubbles: true }));
      await Promise.resolve();
    });
    expect(memberFetch).toHaveBeenCalledWith(
      `/professionals/me/conversations/${ID}/stage`,
      expect.anything(),
      { method: 'PATCH', body: { stage: 'site_visit' } },
    );
  });

  describe('the profile checklist (HZ-02 FR-5)', () => {
    const profile = (missing: object[]) => ({
      missing,
      visible: false,
      reason_if_hidden: null,
      rule: 'TEST rule',
    });
    const answer = (missing: object[], leads: object[] = [lead]) =>
      memberFetch.mockImplementation((path) =>
        Promise.resolve({
          ok: true,
          status: 200,
          data: path.endsWith('/completeness')
            ? profile(missing)
            : path.endsWith('/metrics')
              ? metrics
              : { counts, leads, reply_due: 1 },
        }),
      );
    const bio = { code: 'bio', label: 'About you', reason: 'TEST reason', jump_to: 'profile.bio' };

    it('links each missing item to where it is added, and the checklist itself', async () => {
      answer([bio]);
      await show();
      const item = host.querySelector('a[href="/professionals/checklist?item=bio"]');
      expect(item?.textContent).toBe('About you');
      expect(host.querySelector('a[href="/professionals/checklist"]')).not.toBeNull();
    });

    it('an empty board sends an incomplete profile to the checklist', async () => {
      answer([bio], []);
      await show();
      const link = [...host.querySelectorAll('a')].find(
        (a) => a.textContent === 'Complete your profile',
      );
      expect(link?.getAttribute('href')).toBe('/professionals/checklist');
      expect(host.textContent).not.toContain('in the Tatva app');
    });

    it('is not linked while the checklist is off', async () => {
      await show();
      expect(host.querySelector('a[href^="/professionals/checklist"]')).toBeNull();
    });
  });

  it('offline: the leads stay, read only, and are read again on reconnecting (FR-7)', async () => {
    let online = true;
    vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online);
    const go = (to: boolean) =>
      act(async () => {
        online = to;
        window.dispatchEvent(new Event(to ? 'online' : 'offline'));
        await Promise.resolve();
      });
    await show();
    await go(false);
    expect(host.textContent).toContain('Asha');
    expect(host.textContent).toContain('You are offline. These are your leads as last loaded.');
    expect(host.querySelector('select')!.disabled).toBe(true);
    expect(host.querySelector('textarea')!.readOnly).toBe(true);
    const save = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Save note')!;
    expect(save.disabled).toBe(true);
    expect(save.getAttribute('aria-disabled')).toBe('true');
    // Reconnecting reads again; a read that fails leaves the leads on screen.
    const before = memberFetch.mock.calls.length;
    memberFetch.mockResolvedValue({ ok: false, status: 0, code: 'NETWORK' });
    await go(true);
    expect(memberFetch.mock.calls.length).toBeGreaterThan(before);
    expect(host.textContent).toContain('Asha');
    expect(host.textContent).not.toContain('You are offline');
    expect(host.querySelector('select')!.disabled).toBe(false);
    vi.restoreAllMocks();
  });

  it('HZ-10 section 6: opens the consultation card with the answers the client gave', async () => {
    const base = memberFetch.getMockImplementation()!;
    let ok = false;
    memberFetch.mockImplementation((path, schema, init) => {
      if (path === `/conversations/${ID}/consultation`)
        return Promise.resolve(
          ok
            ? {
                ok: true,
                status: 200,
                data: {
                  room_type: 'kitchen',
                  area_sqft: 120,
                  budget_band: '5_to_15l',
                  timeline: '1_to_3_months',
                  pincode: null,
                  mode: 'video_call',
                  windows: [{ date: '2030-01-05', part: 'morning' }],
                  status: 'requested',
                },
              }
            : { ok: false, status: 0 },
        );
      if (path.endsWith('/pipeline'))
        return Promise.resolve({
          ok: true,
          status: 200,
          data: {
            counts,
            leads: [{ ...lead, request: { room_type: 'kitchen', mode: 'video_call' } }],
            reply_due: 1,
          },
        });
      return base(path, schema, init);
    });
    const asked = () => memberFetch.mock.calls.filter(([p]) => p.endsWith('/consultation')).length;
    await show();
    const card = host.querySelector('details')!;
    // Nothing is read until it is opened.
    expect(asked()).toBe(0);
    await act(async () => {
      card.open = true;
      card.dispatchEvent(new Event('toggle'));
      await Promise.resolve();
    });
    expect(card.textContent).toContain('The request did not load');
    ok = true;
    await act(async () => {
      card.querySelector('button')!.click();
      await Promise.resolve();
    });
    expect(card.textContent).toContain('about 120 sq ft');
    expect(card.textContent).toContain('Budget: ');
    expect(card.textContent).toContain('Start: ');
    expect(card.textContent).toMatch(/Times: Sat,? 5 Jan, morning/);
    expect(card.textContent).not.toContain('Pincode');
    expect(asked()).toBe(2);
  });

  it('says so when the account has no leads page', async () => {
    memberFetch.mockResolvedValue({ ok: false, status: 404, code: 'NOT_FOUND', details: {} });
    await show();
    expect(host.textContent).toContain('not available');
  });

  it('sends somebody who has not registered yet to registration', async () => {
    memberFetch.mockResolvedValue({
      ok: false,
      status: 404,
      code: 'NOT_FOUND',
      details: { reason: 'not_started' },
    });
    await show();
    expect(host.querySelector('a[href="/professionals/register"]')).not.toBeNull();
    expect(host.textContent).not.toContain('not available');
  });

  it('exists only with the switch and the member shell on', () => {
    const on = (ids: string[]) =>
      siteFeaturesFrom(
        {
          flags: Object.fromEntries(ids.map((k) => [k, { state: 'on', missing: [] }])),
        },
        { WEB_MEMBER_SIGNIN: 'on' },
      ).proPipeline;
    expect(on(['web_member_shell'])).toBeUndefined();
    expect(on(['mvx_pro_pipeline'])).toBeUndefined();
    expect(on(['web_member_shell', 'mvx_pro_pipeline'])).toBe(true);
  });
});
