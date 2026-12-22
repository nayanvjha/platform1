// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { siteFeaturesFrom } from '@/lib/site-features';

/** HZ-10 FR-7: the web board. Every name and figure is a TEST FIXTURE. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Reply = { ok: boolean; status: number; data?: unknown; code?: string };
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

  it('says so when the account has no leads page', async () => {
    memberFetch.mockResolvedValue({ ok: false, status: 404, code: 'NOT_FOUND' });
    await show();
    expect(host.textContent).toContain('not available');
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
