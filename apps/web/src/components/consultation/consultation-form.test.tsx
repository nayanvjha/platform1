// @vitest-environment jsdom
import { consultationDays } from '@tatva/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetProjectContext } from '@/lib/project-context';
import { memberFetch } from '@/lib/member-api';
import { consultationApi } from './consultation-client';
import { CONSULT_COPY, todayInIndia } from './consultation-copy';
import { ConsultationForm } from './ConsultationForm';

/** HZ-09 FR-2 and FR-8 on the web: filled from the project, and nothing lost when signed out. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/lib/member-api', () => ({ memberFetch: vi.fn() }));
const readNotes = vi.hoisted(() => vi.fn());
vi.mock('../canvas/canvas-client', () => ({ readNotesSummary: readNotes }));
vi.mock('./consultation-client', () => ({ consultationApi: { create: vi.fn() } }));
const fetcher = vi.mocked(memberFetch);
const create = vi.mocked(consultationApi.create);
const refuse = (status: number, code: string) =>
  create.mockResolvedValue({ ok: false, status, code, details: {} });

const AREA = '55555555-5555-4555-8555-555555555555';
let host: HTMLDivElement;
let root: Root;
const settle = async () => {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
};
const show = (prefill: boolean, notesFrom: string | null = null, sample = false) =>
  act(async () => {
    root.render(
      <ConsultationForm
        professionalId="11111111-1111-4111-8111-111111111111"
        professionalName="Rohit Bansal"
        slug="rohit-bansal"
        replies={null}
        prefill={prefill}
        notesFrom={notesFrom}
        sample={sample}
      />,
    );
    await settle();
  });
const field = <T extends HTMLInputElement | HTMLSelectElement>(label: string) =>
  [...host.querySelectorAll('label')]
    .find((l) => l.querySelector('span')?.textContent === label)!
    .querySelector<T>('input, select')!;
const change = (el: HTMLElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el) as object, 'value')!.set!.call(
      el,
      value,
    );
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
    await settle();
  });
const submit = () =>
  act(async () => {
    host.querySelector<HTMLButtonElement>('[data-testid=consult-send]')!.click();
    await settle();
  });
const marks = () => host.textContent.split(CONSULT_COPY.fromProject).length - 1;

beforeEach(() => {
  forgetProjectContext();
  sessionStorage.clear();
  create.mockReset();
  refuse(409, 'CONVERSATION_CLOSED');
  fetcher.mockReset();
  fetcher.mockImplementation((path) => {
    const data = path.startsWith('/me/projects')
      ? { data: [{ id: 'p1', name: 'Rao home', role: 'owner', invite_id: null }] }
      : path === '/locations'
        ? { data: [{ id: AREA, name: 'Sector 56' }] }
        : {
            context_version: 1,
            project: { kind: 'project' },
            request_brief: {
              room_focus: 'kitchen',
              area_sqft: 120,
              budget_band: '5_to_15l',
              timeline: 'exploring',
              locality_id: AREA,
              pincode: '122011',
            },
          };
    return Promise.resolve({ ok: true, status: 200, data } as never);
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('the consultation form', () => {
  it('goes to the first missing answer when Send is pressed', async () => {
    document.body.append(host);
    await show(false);
    await submit();
    await act(() => new Promise((r) => requestAnimationFrame(() => r(undefined))));
    expect(document.activeElement).toBe(field(CONSULT_COPY.room));
    expect(create).not.toHaveBeenCalled();
  });
  it('never says a sample profile can answer', async () => {
    await show(false, null, true);
    expect(host.textContent).toContain(CONSULT_COPY.sampleNote);
    expect(host.textContent).not.toContain('They can answer');
    await show(false);
    expect(host.textContent).toContain('They can answer in one reply');
  });

  it('fills and marks every answer the project holds, and sends them untouched', async () => {
    await show(true);
    expect(marks()).toBe(6);
    // Kept answers are what was typed here, never what the project filled.
    expect(sessionStorage.getItem('tatva-consultation-rohit-bansal')).not.toContain('122011');
    await submit();
    expect(create.mock.calls[0]![0]).toMatchObject({
      home_project_id: 'p1',
      room_type: 'kitchen',
      area_sqft: 120,
      budget_band: '5_to_15l',
      timeline: 'exploring',
      locality_id: AREA,
      pincode: '122011',
    });
    expect(create.mock.calls[0]![0]).not.toHaveProperty('update_project');
  });

  it('after "Update my project too", the next request reads the project again', async () => {
    const reads = () => fetcher.mock.calls.filter(([p]) => p.includes('/context')).length;
    const tick = () =>
      act(async () => {
        [...host.querySelectorAll('label')]
          .find((l) => l.textContent.includes(CONSULT_COPY.updateProject))!
          .querySelector('input')!
          .click();
        await settle();
      });
    await show(true);
    expect(reads()).toBe(1);
    create.mockResolvedValue({
      ok: true,
      status: 201,
      data: { conversation: { id: 'c1' } },
    } as never);
    await tick();
    await submit();
    expect(create.mock.calls[0]![0]).toMatchObject({ update_project: true });
    act(() => root.unmount());
    root = createRoot(host);
    await show(true);
    expect(reads()).toBe(2);
  });

  it('lets an answer given here win, an emptied one too', async () => {
    await show(true);
    await change(field(CONSULT_COPY.area), '90');
    await change(field(CONSULT_COPY.pincode), '');
    await change(field(CONSULT_COPY.locality), '');
    expect(marks()).toBe(3);
    await submit();
    const body = create.mock.calls[0]![0];
    expect(body).toMatchObject({ area_sqft: 90, room_type: 'kitchen' });
    expect(body).not.toHaveProperty('pincode');
    expect(body).not.toHaveProperty('locality_id');
  });

  it('AI-12 FR-9: a concept brings its line into the message, and takes it away when unticked', async () => {
    const CONCEPT = '99999999-9999-4999-8999-999999999999';
    const base = fetcher.getMockImplementation()!;
    fetcher.mockImplementation((path, schema, init) => {
      const data = path.startsWith('/me/ai-selections/target')
        ? { project: { id: 'p1' } }
        : path.includes('kind=redesign_version')
          ? { data: [{ ref_id: CONCEPT, title: 'Warm study', available: true }] }
          : path.includes('/assets')
            ? { data: [] }
            : path === '/home-projects/p1'
              ? { brief: null, plans: [] }
              : null;
      return data
        ? Promise.resolve({ ok: true, status: 200, data } as never)
        : base(path, schema, init);
    });
    await act(async () => {
      root.render(
        <ConsultationForm
          professionalId="11111111-1111-4111-8111-111111111111"
          professionalName="Rohit Bansal"
          slug="rohit-bansal"
          replies={null}
          prefill
          share
          concepts
          conceptId={CONCEPT}
        />,
      );
      await settle();
    });
    // The projects, then where the picture is, then what that project can share.
    for (let i = 0; i < 4; i += 1) await act(settle);
    const message = () => host.querySelector('textarea')!.value;
    expect(message()).toBe('This is a concept picture, not a plan.');
    await submit();
    expect(create.mock.calls[0]![0]).toMatchObject({
      home_project_id: 'p1',
      concept_version_ids: [CONCEPT],
      message: 'This is a concept picture, not a plan.',
    });
    const tick = [...host.querySelectorAll('label')]
      .find((l) => l.textContent === 'Tatva AI concept: Warm study')!
      .querySelector('input')!;
    await act(async () => {
      tick.click();
      await settle();
    });
    expect(message()).toBe('');
    expect(sessionStorage.getItem('tatva-consultation-rohit-bansal')).not.toContain('concept');
  });

  it('reads no context while its switch is off', async () => {
    await show(false);
    expect(fetcher.mock.calls.some(([p]) => p.includes('/context'))).toBe(false);
    expect(marks()).toBe(0);
  });

  it('sends a signed-out visitor to sign in and back, with the answers kept in this tab', async () => {
    refuse(401, 'UNAUTHENTICATED');
    await show(false);
    await change(field(CONSULT_COPY.room), 'study');
    await change(field(CONSULT_COPY.budget), 'under_5l');
    await change(field(CONSULT_COPY.timeline), 'exploring');
    await submit();
    expect(host.querySelector('a')!.getAttribute('href')).toBe(
      `/sign-in?next=${encodeURIComponent('/professionals/rohit-bansal/enquire')}`,
    );
    act(() => root.unmount());
    root = createRoot(host);
    await show(false);
    expect(field(CONSULT_COPY.room).value).toBe('study');
    expect(field(CONSULT_COPY.budget).value).toBe('under_5l');
  });

  it('says when it is offline and keeps the answers', async () => {
    refuse(0, 'NETWORK');
    await show(true);
    await submit();
    expect(host.querySelector('[role=alert]')?.textContent).toBe(CONSULT_COPY.offline);
  });

  describe('opened from the notes of a moodboard (MB-07 FR-6)', () => {
    const NOTES = 'Sofa: Darker\nWall: Damp';
    const lines = { lines: [{ line: 'Sofa: Darker' }, { line: 'Wall: Damp' }] };
    const box = () => host.querySelector('textarea')!;
    const press = (words: string) =>
      act(async () => {
        [...host.querySelectorAll('button')].find((b) => b.textContent === words)!.click();
        await settle();
      });
    beforeEach(() => readNotes.mockReset());

    it('the notes are the message, marked, and go only as words', async () => {
      readNotes.mockResolvedValue({ ok: true, data: lines });
      await show(true, 'board-1');
      expect(readNotes).toHaveBeenCalledWith('board-1');
      expect(box().value).toBe(NOTES);
      expect(host.textContent).toContain(CONSULT_COPY.fromNotes(2, 2));
      await submit();
      const body = create.mock.calls[0]![0];
      expect(body).toMatchObject({ message: NOTES });
      expect(JSON.stringify(body)).not.toContain('board-1');
    });

    it('a message written before stays, with the notes on offer', async () => {
      sessionStorage.setItem(
        'tatva-consultation-rohit-bansal',
        JSON.stringify({
          room: 'study',
          area: '',
          band: '',
          timeline: '',
          locality: '',
          pincode: '',
          mode: 'message_first',
          windows: [],
          message: 'An L-shaped kitchen.',
        }),
      );
      readNotes.mockResolvedValue({ ok: true, data: lines });
      await show(false, 'board-1');
      expect(box().value).toBe('An L-shaped kitchen.');
      await press(CONSULT_COPY.notesUse);
      expect(box().value).toBe(NOTES);
    });

    it('says when they did not load, and loads them again', async () => {
      readNotes.mockResolvedValueOnce({ ok: false, status: 0 });
      readNotes.mockResolvedValueOnce({ ok: true, data: lines });
      await show(false, 'board-1');
      expect(host.textContent).toContain(CONSULT_COPY.notesFailed);
      await press(CONSULT_COPY.notesRetry);
      expect(box().value).toBe(NOTES);
    });
  });

  it('offers only the parts of today that are still to come', async () => {
    // 28 Dec 2026, 13:00 in India: the morning is over.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T07:30:00Z') });
    try {
      await show(true);
      const press = (text: string) =>
        act(async () => {
          [...host.querySelectorAll('button')].find((b) => b.textContent === text)!.click();
          await settle();
        });
      const picker = () =>
        [...host.querySelectorAll('select')].find((x) => x.querySelector('[value=evening]'))!;
      const parts = () => [...picker().options].map((o) => o.value);
      await press(CONSULT_COPY.addTime);
      await press('Today');
      expect(parts()).toEqual(['afternoon', 'evening']);
      expect(picker().value).toBe('afternoon');
      await press('Tomorrow');
      expect(parts()).toHaveLength(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('offers Today, Tomorrow, Weekend and another date for a time (HZ-09 section 6)', async () => {
    await show(true);
    const press = (text: string) =>
      act(async () => {
        [...host.querySelectorAll('button')]
          .filter((b) => b.textContent === text)
          .at(-1)!
          .click();
        await settle();
      });
    await press(CONSULT_COPY.addTime);
    const days = consultationDays(todayInIndia());
    expect(host.querySelector('input[type=date]')).toBeNull();
    await press(days.at(-1)!.label);
    await press(CONSULT_COPY.addTime);
    // Every time has its own days: the last is the second time's.
    await act(async () => {
      [...host.querySelectorAll('button')]
        .filter((b) => b.textContent === days.at(-2)!.label)
        .at(-1)!
        .click();
      await settle();
    });
    // The second time is changed to a date of the member's own.
    const others = [...host.querySelectorAll('button')].filter(
      (b) => b.textContent === CONSULT_COPY.anotherDay,
    );
    await act(async () => {
      others[1]!.click();
      await settle();
    });
    const later = new Date(Date.parse(`${todayInIndia()}T00:00:00Z`) + 30 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    await change(host.querySelector<HTMLInputElement>('input[type=date]')!, later);
    await submit();
    expect(create.mock.calls[0]![0].windows).toEqual([
      { date: days.at(-1)!.date, part: 'morning' },
      { date: later, part: 'morning' },
    ]);
  });
});
