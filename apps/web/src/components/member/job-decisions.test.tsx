// @vitest-environment jsdom
import { buttonClass } from '@tatva/ui-web';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** U1: the look and the failed state of the job page. Every name and figure is a TEST FIXTURE. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const memberFetch = vi.fn<(path: string) => Promise<unknown>>();
vi.mock('@/lib/member-api', () => ({ memberFetch: (path: string) => memberFetch(path) }));
vi.mock('./JobEstimate', () => ({ JobEstimate: () => null }));
const { JobDecisions } = await import('./JobDecisions');

const JOB = '00000000-0000-4000-8000-00000000a021';
const project = {
  id: JOB,
  title: 'Kitchen and living room',
  professional_name: 'Ankit Sharma',
  homeowner: { display_name: 'Priya', is_former_member: false },
  current_estimate: { version: 1, status: 'sent', total_paise: 100 },
  needs_me: ['review_estimate'],
  frozen: false,
  my_side: 'homeowner',
};
const milestone = { id: 'm1', title: 'Carcass fixed', status: 'submitted', agreed_condition: '' };
let down = false;
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  down = false;
  memberFetch.mockImplementation((path) => {
    if (path === `/projects/${JOB}`)
      return Promise.resolve(
        down ? { ok: false, status: 500 } : { ok: true, status: 200, data: project },
      );
    if (path.endsWith('/milestones'))
      return Promise.resolve({ ok: true, status: 200, data: { data: [milestone] } });
    if (path.endsWith('/issues'))
      return Promise.resolve({ ok: true, status: 200, data: { data: [] } });
    return Promise.resolve({ ok: true, status: 200, data: { stale: false } });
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
    (b) => b.textContent === name,
  )!;

it('fills only the first decision that waits', async () => {
  act(() => root.render(<JobDecisions projectId="p" jobId={JOB} />));
  await settle();
  expect(button('Accept estimate', '[data-testid=decision-estimate]').className).toBe(
    buttonClass('primary'),
  );
  expect(button('Confirm milestone', '[data-testid=decision-milestone]').className).toBe(
    buttonClass('secondary'),
  );
});

it('a job that could not be loaded can be tried again', async () => {
  down = true;
  act(() => root.render(<JobDecisions projectId="p" jobId={JOB} />));
  await settle();
  down = false;
  act(() => button('Retry').click());
  await settle();
  expect(host.querySelector('h1')?.textContent).toBe('Kitchen and living room');
});

it('shows what the other person did while the page is open, and leaves an open decision alone', async () => {
  // jsdom has no dialog: opening one only has to mark it open.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  vi.useFakeTimers();
  try {
    let status = 'in_progress';
    const usual = memberFetch.getMockImplementation()!;
    memberFetch.mockImplementation((path) =>
      path.endsWith('/milestones')
        ? Promise.resolve({ ok: true, status: 200, data: { data: [{ ...milestone, status }] } })
        : usual(path),
    );
    const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
    act(() => root.render(<JobDecisions projectId="p" jobId={JOB} />));
    await pass(0);
    expect(host.querySelector('[data-testid=decision-milestone]')).toBeNull();
    status = 'submitted';
    await pass(5_000);
    expect(host.querySelector('[data-testid=decision-milestone]')).not.toBeNull();
    act(() => button('Confirm milestone', '[data-testid=decision-milestone]').click());
    const reads = memberFetch.mock.calls.length;
    await pass(20_000);
    expect(memberFetch.mock.calls.length).toBe(reads);
  } finally {
    vi.useRealTimers();
  }
});
