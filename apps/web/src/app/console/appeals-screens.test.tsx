// @vitest-environment jsdom
import type { AdminAppeal, AdminAppealCase, ModerationCase } from '@tatva/contracts';
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** PT-10 part 3 in the console: appeals and the one queue. TEST FIXTURES only. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/appeals',
  useSearchParams: () => new URLSearchParams(),
}));
const adminRead = vi.fn();
const adminSend = vi.fn();
vi.mock('@/lib/admin-client', async (original) => ({
  ...(await original<object>()),
  adminRead: (...a: unknown[]) => adminRead(...a) as unknown,
  adminSend: (...a: unknown[]) => adminSend(...a) as unknown,
}));
// jsdom has no modal dialogs.
Object.assign(HTMLDialogElement.prototype, {
  showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  },
  close(this: HTMLDialogElement) {
    this.removeAttribute('open');
  },
});

const { AdminApiError } = await import('@/lib/admin-client');
const { appealColumns } = await import('./(app)/appeals/columns');
const { AppealCase } = await import('./(app)/appeals/[id]/AppealCase');
const { caseHref, moderationColumns } = await import('./(app)/moderation/columns');
const { navFor } = await import('@/components/admin/nav');
const { appealRefusal } = await import('@/lib/appeals');
const { rememberReason } = await import('@/lib/verification-session');

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const at = '2026-12-20T10:00:00.000Z';
const appeal = (over: Partial<AdminAppeal> = {}): AdminAppeal => ({
  id: id(1),
  kind: 'report',
  case_id: id(2),
  target_type: 'photo_answer',
  target_id: id(3),
  decision_reason: 'spam',
  decided_at: at,
  original_staff: { id: id(4), name: 'TEST Staff' },
  member_user_id: id(5),
  created_at: at,
  outcome: null,
  appeal_decided_at: null,
  appeal_decided_by: null,
  can_decide: true,
  earlier_rights_notices: null,
  ...over,
});
const words = (ui: ReactElement) => {
  const d = document.createElement('div');
  d.innerHTML = renderToStaticMarkup(ui);
  return d;
};
const cell = <R,>(cols: { key: string; render: (r: R) => unknown }[], key: string, r: R) =>
  words(<>{cols.find((c) => c.key === key)!.render(r) as ReactElement}</>);

describe('appeals list', () => {
  it('names the first decision and who made it', () => {
    const out = cell(appealColumns('ops'), 'decision', appeal()).textContent;
    expect(out).toContain('Spam');
    expect(out).toContain('TEST Staff');
    const rights = appeal({
      kind: 'removal',
      decision_reason: 'rights_holder',
      earlier_rights_notices: 2,
    });
    expect(cell(appealColumns('ops'), 'decision', rights).textContent).toContain(
      'Rights holder notice',
    );
    expect(cell(appealColumns('ops'), 'decision', rights).textContent).toContain(
      '2 earlier rights notices',
    );
  });

  it('gives Support no way in, and tells the first decider that someone else must decide', () => {
    expect(cell(appealColumns('support'), 'target', appeal()).querySelector('a')).toBeNull();
    expect(cell(appealColumns('support'), 'status', appeal()).textContent).toContain(
      'Requires Ops role',
    );
    expect(cell(appealColumns('ops'), 'target', appeal()).querySelector('a')).not.toBeNull();
    const own = cell(appealColumns('ops'), 'status', appeal({ can_decide: false }));
    expect(own.textContent).toContain('Someone else must decide');
    // Nobody knows who decided first, so nobody can decide it here.
    const unknown = cell(
      appealColumns('ops'),
      'status',
      appeal({ can_decide: false, original_staff: null }),
    );
    expect(unknown.textContent).toContain('Cannot be decided here');
  });
});

describe('the one queue', () => {
  const base = { target_id: id(3), received_at: at, due_at: at, subject_user_id: null };
  const report: ModerationCase = {
    ...base,
    kind: 'report',
    id: id(6),
    overdue: false,
    target_type: 'message',
    reason: 'privacy',
    status: 'open',
    severity: 'high',
    open_reports_on_target: 3,
  };
  const removal: ModerationCase = {
    ...base,
    kind: 'removal',
    id: id(7),
    overdue: true,
    target_type: 'file',
    reason: 'rights_holder',
    status: 'acknowledged',
    acknowledge_due_at: null,
    counter_notice_at: at,
    earlier_rights_notices: 1,
  };
  it('shows both kinds with their reason, clock and where they open', () => {
    const cols = moderationColumns();
    expect(cell(cols, 'reason', report).textContent).toBe('Privacy3 reports');
    expect(cell(cols, 'status', removal).textContent).toBe('Overdue');
    expect(cell(cols, 'reason', removal).textContent).toContain('1 earlier rights notice on');
    expect(caseHref(report)).toBe(`/reports/${id(6)}?t=message`);
    expect(caseHref(removal)).toBe('/removal-requests?status=overdue');
  });
  it('is in the menu only while the switch is on', () => {
    const hrefs = (on: boolean) =>
      navFor('super_admin', { appeals: on }).flatMap((g) => g.items.map((i) => i.href));
    expect(hrefs(true)).toEqual(expect.arrayContaining(['/moderation', '/appeals']));
    expect(hrefs(false)).not.toContain('/appeals');
    expect(hrefs(false)).not.toContain('/moderation');
  });
});

describe('one appeal', () => {
  let root: Root;
  let host: HTMLElement;
  let record: AdminAppealCase;
  const settle = () => new Promise<void>((r) => setTimeout(r, 0));
  const button = (name: string) =>
    [...host.querySelectorAll('button')].find((b) => b.textContent === name);
  const press = (name: string) =>
    act(() => {
      button(name)!.click();
      return settle();
    });
  const show = (n = 1) =>
    act(() => {
      root.render(<AppealCase appealId={id(n)} role="ops" />);
      return settle();
    });
  beforeEach(() => {
    sessionStorage.clear();
    record = { ...appeal(), reason: 'TEST it is my own photo', counter_notice: null };
    adminRead.mockReset().mockImplementation(() => Promise.resolve(record));
    adminSend.mockReset();
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });
  const typeReason = () =>
    act(() => {
      const box = host.querySelector('textarea')!;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        box,
        'TEST checked',
      );
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });

  it('decides with a reason and says what happened to the content', async () => {
    rememberReason(`appeal:${id(1)}`, 'TEST access');
    await show();
    expect(host.textContent).toContain('TEST it is my own photo');
    expect(adminRead.mock.calls[0]![2]).toEqual({ accessReason: 'TEST access' });
    adminSend.mockResolvedValue({ id: id(1), outcome: 'overturned', content_state: 'restoring' });
    await press('Change it and put the content back');
    typeReason();
    record = { ...record, outcome: 'overturned', appeal_decided_at: at };
    await press('Put it back');
    expect(adminSend.mock.calls[0]!.slice(0, 3)).toEqual([
      'POST',
      `/appeals/${id(1)}/decision`,
      { outcome: 'overturned' },
    ]);
    expect(adminSend.mock.calls[0]![4]).toBe('TEST checked');
    expect(host.textContent).toContain('This can take a few minutes');
    expect(button('Keep the decision')).toBeUndefined();
  });

  it('says why it cannot be put back, and keeps the dialog open', async () => {
    rememberReason(`appeal:${id(1)}`, 'TEST access');
    await show();
    adminSend.mockRejectedValue(
      new AdminApiError('APPEAL_RESTORE_UNAVAILABLE', { reason: 'content_gone' }),
    );
    await press('Change it and put the content back');
    typeReason();
    await press('Put it back');
    expect(host.textContent).toContain('The content no longer exists');
    expect(host.querySelector('textarea')).not.toBeNull();
  });

  it('shows no controls to the person who made the first decision', async () => {
    rememberReason(`appeal:${id(1)}`, 'TEST access');
    record = { ...record, can_decide: false };
    await show();
    expect(host.textContent).toContain('someone else must decide');
    expect(button('Keep the decision')).toBeUndefined();
    expect(appealRefusal('APPEAL_SAME_STAFF', {})).toContain('someone else must decide');
  });

  it('asks why before anything is read', async () => {
    await show(99);
    expect(host.textContent).toContain('Why are you opening this appeal?');
    expect(adminRead).not.toHaveBeenCalled();
  });
});
