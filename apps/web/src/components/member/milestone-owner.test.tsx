// @vitest-environment jsdom
import { CLIENT_FEATURE, HEADER, type MilestoneOwner as Owner } from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HUB } from '@/lib/job-hub';

/** QA-05: the job page says who looks after a milestone and lets either person choose. */

const memberFetch = vi.hoisted(() =>
  vi.fn<
    (
      path: string,
      s: unknown,
      init?: { method?: string; body?: unknown; headers?: Record<string, string> },
    ) => Promise<unknown>
  >(),
);
vi.mock('@/lib/member-api', () => ({ memberFetch }));

import { MilestoneOwner } from './MilestoneOwner';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MEMBER = '00000000-0000-4000-8000-00000000d001';
const people = [
  { ref: 'homeowner', name: 'Priya' },
  { ref: 'professional', name: 'Ankit Sharma' },
  { ref: MEMBER, name: 'Ravi' },
];
const ok = (data: unknown) => ({ ok: true, status: 200, data });
const no = (status: number, code: string) => ({ ok: false, status, code, details: {} });

let host: HTMLDivElement;
let root: Root;
let written: unknown;
const onSaved = vi.fn();
const onStale = vi.fn();
beforeEach(() => {
  onSaved.mockReset();
  onStale.mockReset();
  written = ok({ id: 'm1' });
  memberFetch.mockReset();
  memberFetch.mockImplementation((path, _s, init) =>
    Promise.resolve(init?.method === 'PUT' ? written : ok({ data: people })),
  );
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 5))));
const draw = async (owner: Owner | null, canChange = true) => {
  act(() =>
    root.render(
      <MilestoneOwner
        jobId="job"
        id="m1"
        owner={owner}
        mySide="homeowner"
        canChange={canChange}
        online
        onSaved={onSaved}
        onStale={onStale}
      />,
    ),
  );
  await settle();
};
const press = async (name: string) => {
  const b = [...host.querySelectorAll('button')].find((x) => x.textContent === name);
  act(() => b!.click());
  await settle();
};
const choose = (value: string) =>
  act(() => {
    const s = host.querySelector('select')!;
    s.value = value;
    s.dispatchEvent(new Event('change', { bubbles: true }));
  });

it('offers the people of the project and saves the one chosen', async () => {
  await draw(null);
  expect(host.textContent).toContain(`${HUB.owner}: ${HUB.ownerNone}`);
  await press(HUB.ownerChoose);
  const select = host.querySelector('select')!;
  expect(host.querySelector(`label[for="${select.id}"]`)!.textContent).toBe(HUB.owner);
  expect([...select.options].map((o) => o.textContent)).toEqual([
    HUB.ownerNone,
    'You (Homeowner)',
    'Ankit Sharma (Professional on this job)',
    'Ravi (On the home project)',
  ]);
  choose(MEMBER);
  await press(HUB.ownerSave);
  const put = memberFetch.mock.calls.find(([, , i]) => i?.method === 'PUT')!;
  expect(put[0]).toBe('/projects/job/milestones/m1/owner');
  expect(put[2]!.body).toEqual({ owner: MEMBER });
  expect(put[2]!.headers).toEqual({ [HEADER.clientFeatures]: CLIENT_FEATURE.milestoneOwner });
  expect(onSaved).toHaveBeenCalledTimes(1);
  expect(host.querySelector('[role=status]')!.textContent).toBe(HUB.ownerSaved);
});

it('can be cleared to nobody', async () => {
  await draw({ ref: MEMBER, name: 'Ravi' });
  await press(HUB.ownerChange);
  expect(host.querySelector('select')!.value).toBe(MEMBER);
  choose('');
  await press(HUB.ownerSave);
  expect(memberFetch.mock.calls.at(-1)![2]!.body).toEqual({ owner: null });
});

it('says so when the person has left, and when the milestone changed meanwhile', async () => {
  await draw(null);
  await press(HUB.ownerChoose);
  choose(MEMBER);
  written = no(400, 'VALIDATION_FAILED');
  await press(HUB.ownerSave);
  expect(host.querySelector('[role=alert]')!.textContent).toBe(HUB.ownerLeft);
  expect(host.querySelector('select')).not.toBeNull();
  written = no(409, 'PROJECT_STATE');
  await press(HUB.ownerSave);
  expect(host.querySelector('[role=alert]')!.textContent).toBe(HUB.ownerStale);
  expect(onStale).toHaveBeenCalledTimes(1);
});

it('an owner the reader may not know stays chosen, and saving as it is clears nobody', async () => {
  await draw({ ref: null, name: null });
  await press(HUB.ownerChange);
  const select = host.querySelector('select')!;
  expect(select.selectedOptions[0]!.textContent).toBe(HUB.ownerHidden);
  await press(HUB.ownerSave);
  expect(memberFetch.mock.calls.some(([, , i]) => i?.method === 'PUT')).toBe(false);
  expect(host.querySelector('select')).toBeNull();
  // Nobody can still be chosen on purpose.
  await press(HUB.ownerChange);
  choose('');
  await press(HUB.ownerSave);
  expect(memberFetch.mock.calls.at(-1)![2]!.body).toEqual({ owner: null });
});

it('is only read once the milestone is confirmed, and never names a person the reader may not know', async () => {
  await draw({ ref: null, name: null }, false);
  expect(host.textContent).toBe(`${HUB.owner}: ${HUB.ownerHidden}`);
});
