// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** PT-09 FR-9 on the web. Every name and word is a TEST FIXTURE. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Reply = { ok: boolean; status: number; data?: unknown; code?: string; details?: object };
const memberFetch = vi.fn<(path: string, schema: unknown, init?: unknown) => Promise<Reply>>();
let privacyOn: boolean | 'failed' = false;
const readSwitches = (): Promise<Reply> =>
  Promise.resolve(
    privacyOn === 'failed'
      ? { ok: false, status: 0, code: 'NETWORK' }
      : {
          ok: true,
          status: 200,
          data: { flags: { mvx_moderation_v2: { state: privacyOn ? 'on' : 'off' } } },
        },
  );
vi.mock('@/lib/member-api', () => ({
  // The switches are read apart, so the other calls stay countable.
  memberFetch: (path: string, schema: unknown, init?: unknown) =>
    path === '/app/features' ? readSwitches() : memberFetch(path, schema, init),
  csrfToken: () => 'csrf',
}));
const { ReportBlock, ReportForm } = await import('./ReportBlock');

const ID = '00000000-0000-4000-8000-000000000001';
const ok: Reply = { ok: true, status: 201, data: {} };
let root: Root;
let host: HTMLElement;
const onBlocked = vi.fn();
const onReported = vi.fn();

const show = () =>
  act(() => {
    root.render(
      <ReportForm
        target={{ type: 'photo_question', id: ID }}
        block={{ question_id: ID }}
        name="Asha"
        onBlocked={onBlocked}
        onReported={onReported}
      />,
    );
    return new Promise<void>((r) => setTimeout(r, 0));
  });

beforeEach(async () => {
  privacyOn = false;
  memberFetch.mockReset().mockResolvedValue(ok);
  onBlocked.mockReset();
  onReported.mockReset();
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  await show();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const press = (el: Element | null | undefined) =>
  act(() => {
    (el as HTMLElement).click();
    return new Promise<void>((r) => setTimeout(r, 0));
  });
const button = (name: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent === name);
const reason = (value: string) => host.querySelector(`input[value="${value}"]`);
const paths = () => memberFetch.mock.calls.map((c) => c[0]);
const alert = () => host.querySelector('[role="alert"]')?.textContent;

describe('report and block', () => {
  it('sends nothing without a reason, or for "Something else" without words', async () => {
    await press(button('Send report'));
    expect(alert()).toBe('Choose a reason.');
    await press(reason('other'));
    await press(button('Send report'));
    expect(alert()).toBe('Add a few words about what happened.');
    expect(memberFetch).not.toHaveBeenCalled();
  });

  it('reports only, and blocks nobody unless asked', async () => {
    await press(reason('abuse'));
    await press(button('Send report'));
    expect(paths()).toEqual(['/reports']);
    expect(memberFetch.mock.calls[0]![2]).toEqual({
      method: 'POST',
      body: { target_type: 'photo_question', target_id: ID, reason: 'abuse' },
    });
    expect(onReported).toHaveBeenCalledOnce();
    expect(onBlocked).not.toHaveBeenCalled();
  });

  it('still blocks when the item was reported before', async () => {
    memberFetch.mockResolvedValueOnce({ ok: false, status: 409, code: 'REPORT_EXISTS' });
    await press(reason('spam'));
    await press(host.querySelector('input[type="checkbox"]'));
    await press(button('Send report'));
    expect(paths()).toEqual(['/reports', '/blocks']);
    expect(onBlocked).toHaveBeenCalledOnce();
  });

  it('never says blocked when the block failed after the report', async () => {
    memberFetch
      .mockResolvedValueOnce(ok)
      .mockResolvedValueOnce({ ok: false, status: 500, code: 'INTERNAL' });
    await press(reason('spam'));
    await press(host.querySelector('input[type="checkbox"]'));
    await press(button('Send report'));
    expect(host.textContent).toContain('Our team will review this');
    expect(alert()).toContain("couldn't block Asha");
    expect(host.textContent).not.toContain('is blocked');
    expect(onBlocked).not.toHaveBeenCalled();
    await press(button('Block Asha'));
    expect(onBlocked).toHaveBeenCalledOnce();
  });

  it('asks before a block on its own, naming the question and never a user id', async () => {
    await press(button('Block Asha'));
    expect(memberFetch).not.toHaveBeenCalled();
    expect(document.activeElement?.textContent).toContain('Block Asha?');
    await press(button('Block Asha'));
    expect(memberFetch.mock.calls[0]).toMatchObject([
      '/blocks',
      expect.anything(),
      { body: { question_id: ID } },
    ]);
    expect(host.textContent).toContain('Asha is blocked.');
  });

  it('offers the privacy reason only while the switch is on', async () => {
    expect(reason('privacy')).toBeNull();
    for (const state of ['failed', true] as const) {
      act(() => root.unmount());
      root = createRoot(host);
      privacyOn = state;
      await show();
      expect(reason('privacy') !== null).toBe(state === true);
    }
    await press(reason('privacy'));
    await press(button('Send report'));
    expect(memberFetch.mock.calls[0]![2]).toMatchObject({ body: { reason: 'privacy' } });
  });
});

describe('other things a member can report (PT-10)', () => {
  const form = (props: Parameters<typeof ReportForm>[0]) =>
    act(() => {
      root.render(<ReportForm key={props.target.type} {...props} />);
      return new Promise<void>((r) => setTimeout(r, 0));
    });

  it('a person is named by the conversation, never by a user id', async () => {
    await form({
      target: { type: 'user', conversation_id: ID },
      block: { conversation_id: ID },
      name: 'Asha',
      onBlocked,
    });
    await press(reason('spam'));
    await press(button('Send report'));
    expect(memberFetch.mock.calls[0]![2]).toEqual({
      method: 'POST',
      body: { target_type: 'user', conversation_id: ID, reason: 'spam' },
    });
  });

  it('offers no block where there is nobody to block', async () => {
    await form({ target: { type: 'library_design', id: ID } });
    expect(host.querySelector('input[type="checkbox"]')).toBeNull();
    expect(host.textContent).not.toContain('Block');
    await press(reason('spam'));
    await press(button('Send report'));
    expect(paths()).toEqual(['/reports']);
    expect(host.textContent).toContain('Thanks. Our team will review this.');
    act(() => root.render(<ReportBlock target={{ type: 'library_design', id: ID }} />));
    expect(host.querySelector('button')!.textContent).toBe('Report: Report this design');
  });

  it("says when it is the member's own, or gone", async () => {
    memberFetch.mockResolvedValue({ ok: false, status: 409, code: 'SELF_TARGET' });
    await form({ target: { type: 'portfolio_image', id: ID } });
    await press(reason('spam'));
    await press(button('Send report'));
    expect(alert()).toBe("This is yours, so you can't report or block it.");
    memberFetch.mockResolvedValue({ ok: false, status: 404, code: 'NOT_FOUND' });
    await press(button('Send report'));
    expect(alert()).toBe('This is no longer available.');
  });
});

describe('PT-10 FR-3: the item leaves once the thanks are read', () => {
  it('calls onReportedClose when the sheet closes, not when the report is sent', async () => {
    const closed = vi.fn();
    act(() =>
      root.render(
        <ReportBlock
          target={{ type: 'photo_answer', id: ID }}
          name="Asha"
          onReportedClose={closed}
        />,
      ),
    );
    await press(host.querySelector('button'));
    await press(reason('spam'));
    await press(button('Send report'));
    expect(closed).not.toHaveBeenCalled();
    await press(button('Close'));
    expect(closed).toHaveBeenCalledOnce();
  });
});
