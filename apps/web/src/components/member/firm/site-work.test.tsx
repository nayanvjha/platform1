// @vitest-environment jsdom
import { SiteStage, type FirmSite, type SiteQuestion } from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SiteApi } from './site-api';
import { SiteView } from './SiteWork';

/** The site work of a job. Everybody is made up. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const proposal = vi.fn();
const ok = (data: FirmSite) => Promise.resolve({ ok: true as const, status: 200, data });
const site = (done: number, o: Partial<FirmSite> = {}): FirmSite => ({
  agreed: {
    version: 1,
    at: '2026-12-20T10:00:00.000Z',
    room_id: 'r',
    design_version: 3,
    moved_on: false,
  },
  rooms: [{ room_id: 'r', title: 'Bedroom', stages_done: done }],
  can_write: true,
  stages: SiteStage.options.map((stage, i) => ({
    stage,
    due: null,
    late: false,
    done_at: i < done ? '2026-12-22T10:00:00.000Z' : null,
    done_version: i < done ? 1 : null,
    moved: null,
    photos: [],
  })),
  questions: [],
  ...o,
});
const question = (o: Partial<SiteQuestion>): SiteQuestion => ({
  id: 'q',
  question: 'Which side do the shutters open?',
  asked_by: 'Meera',
  asked_at: '2026-12-21T10:00:00.000Z',
  due: null,
  late: false,
  answer: null,
  answered_by: null,
  answered_at: null,
  photos: [],
  ...o,
});
const draw = (first: FirmSite, api: Partial<SiteApi> = {}) =>
  act(() =>
    root.render(
      <SiteView
        key={Math.random()}
        api={api as SiteApi}
        client="Asha Rao"
        first={first}
        onProposal={proposal}
      />,
    ),
  );
const buttons = () => [...host.querySelectorAll('button')].map((b) => b.textContent);
const press = (name: string) =>
  act(async () => {
    [...host.querySelectorAll('button')].find((b) => b.textContent === name)!.click();
    await Promise.resolve();
  });
const type = (label: string, value: string) =>
  act(() => {
    const l = [...host.querySelectorAll('label')].find((x) => x.textContent === label)!;
    const el = document.getElementById(l.htmlFor) as HTMLInputElement;
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement;
    Object.getOwnPropertyDescriptor(proto.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

it('shows no work before the client agreed, only what it waits for', async () => {
  draw({ agreed: null, rooms: [], can_write: false, stages: [], questions: [] });
  expect(host.querySelector('h2')!.textContent).toBe('Work starts when Asha Rao agrees');
  expect(buttons()).toEqual(['Open the proposal']);
  await press('Open the proposal');
  expect(proposal).toHaveBeenCalledOnce();
});

it('names the next step and lets only that one be marked done', async () => {
  const stage = vi.fn(() => ok(site(2)));
  draw(site(1), { stage });
  expect(host.querySelector('h2')!.textContent).toBe('Next: boards cut');
  expect(host.querySelector('[data-testid=site-version]')!.textContent).toContain(
    'version 3 of the room',
  );
  expect(buttons().filter((b) => b === 'Mark done')).toHaveLength(1);
  expect(buttons().filter((b) => b === 'Not done after all')).toHaveLength(1);
  expect(host.querySelector('[aria-current=step]')!.textContent).toContain('No day yet');
  await press('Mark done');
  expect(stage).toHaveBeenCalledWith('boards_cut', { done: true });
  expect(host.querySelector('h2')!.textContent).toBe('Next: made in the workshop');
});

it('asks why when a day moves', async () => {
  const s = site(0);
  s.stages[0]!.due = '2026-12-28';
  const stage = vi.fn(() => ok(s));
  draw(s, { stage });
  await press('Move the day');
  type('Day', '2027-01-04');
  await press('Save the day');
  expect(host.textContent).toContain('Say in a few words why the day moves.');
  expect(stage).not.toHaveBeenCalled();
  type('Why it moves', 'The boards come late.');
  await press('Save the day');
  expect(stage).toHaveBeenCalledWith('measured', {
    due: '2027-01-04',
    reason: 'The boards come late.',
  });
});

it('keeps what was typed when an answer could not be saved', async () => {
  const answer = vi.fn(() =>
    Promise.resolve({
      ok: false as const,
      status: 409,
      code: 'PROJECT_STATE',
      details: { reason: 'answered' },
    }),
  );
  draw(site(1, { questions: [question({})] }), { answer });
  expect(host.textContent).toContain('One open question');
  await press('Answer');
  type('The answer', 'To the left.');
  await press('Save the answer');
  expect(answer).toHaveBeenCalledWith('q', 'To the left.');
  expect(host.querySelector('[role=alert]')!.textContent).toContain('A colleague answered');
  expect(host.querySelector('textarea')!.value).toBe('To the left.');
});

it('gives a person who only reads no buttons', () => {
  draw(site(1, { can_write: false, questions: [question({ late: true, due: '2026-12-22' })] })); // prettier-ignore
  expect(buttons()).toEqual([]);
  expect(host.querySelector('input')).toBeNull();
  expect(host.textContent).toContain('Late. It was needed by 22 Dec 2026');
});

it('warns when the design moved on, and says that every room shows the questions', () => {
  const s = site(1);
  draw({ ...s, agreed: { ...s.agreed!, moved_on: true } });
  expect(host.textContent).not.toContain('every room shows them');
  expect(host.querySelector('[role=note]')!.textContent).toContain('Do not build the new one');
  draw({ ...s, rooms: [...s.rooms, { room_id: 'r2', title: 'Second bedroom', stages_done: 0 }] });
  expect(host.textContent).toContain('every room shows them');
});
