// @vitest-environment jsdom
import {
  BEDROOM_LOOKS,
  LOOK_PICTURE_LABEL,
  ROOM_DESIGN_LINE,
  ROOM_FURNISH_LINE,
  ROOM_IDEAS_LINE,
  ROOM_PICTURE_LABEL,
  type room,
  type RoomDesignsAsk,
  type RoomPictureAsk,
} from '@tatva/contracts';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serverEngine, type Engine } from './room-engine';
import { loadRoom, side, startWords, toggle, type Start } from './room-model';
import { RoomPage } from './RoomPage';
import { recordedStep } from './testing/recorded-room';
import DESIGNS from '../../../../../packages/core/testing/room-designs.json';

type Project = room.Project;
type RoomJob = room.RoomJob;

vi.mock('./Room3D', () => ({ default: ({ label }: { label: string }) => <p>{label}</p> }));

const START: Start = {
  needs: ['queen', 'wardrobe', 'table', 'books'],
  budget: 300_000,
  width: { ft: '12', in: '' },
  length: { ft: '14', in: '0' },
};
const work = recordedStep;
const engine: Engine = { run: work };

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
async function show(node: ReactNode) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(() => Promise.resolve(root.render(node)));
}
async function leave() {
  await act(() => Promise.resolve(root.unmount()));
  host.remove();
}
/** Waits for something that is not there yet. */
const until = <T,>(find: () => T) =>
  vi.waitFor(
    async () => {
      await act(() => new Promise((r) => setTimeout(r, 20)));
      const found = find();
      if (!found) throw new Error('not there yet');
      return found;
    },
    { timeout: 15_000, interval: 30 },
  );
const button = (name: string, within: ParentNode = document) => {
  const b = [...within.querySelectorAll('button')].find((x) => x.textContent?.trim() === name);
  if (!b) throw new Error(`no button "${name}"`);
  return b;
};
const press = async (name: string, within?: ParentNode) =>
  act(() => Promise.resolve(button(name, within).click()));
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const price = () =>
  document.querySelector('section[aria-label="Price and changes"] strong')?.textContent;
async function type(label: string, value: string) {
  const l = [...document.querySelectorAll('label')].find((x) => x.textContent?.trim() === label)!;
  const input = document.getElementById(l.htmlFor) as HTMLInputElement;
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return Promise.resolve();
  });
}

window.scrollTo = () => undefined;

describe('what a person can enter', () => {
  it('reads feet and inches, and says what is wrong with a size that cannot be used', () => {
    expect(side({ ft: '12', in: '' })).toEqual({ mm: 3658 });
    expect(side({ ft: '10', in: '6' })).toEqual({ mm: 3200 });
    for (const bad of [
      { ft: '', in: '' },
      { ft: '12', in: '12' },
      { ft: 'x', in: '' },
      { ft: '3', in: '' },
      { ft: '40', in: '' },
    ])
      expect(side(bad)).toHaveProperty('error');
  });
  it('says which of the two boxes is wrong', () => {
    expect(side({ ft: '12', in: '65' })).toEqual({
      error: 'Use inches below 12, for example 6',
      at: 'in',
    });
    expect(side({ ft: '', in: '65' })).toHaveProperty('at', 'in');
    expect(side({ ft: '', in: '6' })).toHaveProperty('at', 'ft');
    expect(side({ ft: '12.5', in: '' })).toHaveProperty('at', 'ft');
    expect(side({ ft: '3', in: '9' })).toHaveProperty('at', 'ft');
    expect(side({ ft: '20', in: '09' })).toEqual({ mm: 6325 });
  });
  it('writes one plain sentence, keeps one bed, and leaves an unknown budget out', () => {
    expect(startWords(START)).toBe(
      'My bedroom is 3658 mm by 4267 mm. I need a queen bed, a wardrobe with drawers and hinged doors, a study table and bookshelves. Budget Rs 3,00,000.',
    );
    expect(startWords({ ...START, needs: [], budget: null })).toBe(
      'My bedroom is 3658 mm by 4267 mm.',
    );
    expect(toggle(['queen', 'wardrobe'], 'king')).toEqual(['wardrobe', 'king']);
  });
});

describe('the call to the engine', () => {
  const answer = (status: number, body: unknown) =>
    serverEngine(() => Promise.resolve(new Response(JSON.stringify(body), { status }))).run(null, {
      do: 'start',
      words: 'x',
    });
  it('gives back the room, and says which kind of failure it was', async () => {
    const id = crypto.randomUUID();
    const good = {
      project: { schema: 'tatva-intelligence-project-1', id, versions: [] },
      reply: { kind: 'chosen', text: 'ok' },
    };
    expect(await answer(200, good)).toEqual(good);
    await expect(answer(429, {})).rejects.toMatchObject({ why: 'busy' });
    await expect(answer(503, {})).rejects.toMatchObject({ why: 'away' });
    await expect(answer(200, { odd: 1 })).rejects.toMatchObject({ why: 'away' });
    const cut = serverEngine(() => Promise.reject(new TypeError('cut')));
    await expect(cut.run(null, { do: 'start', words: 'x' })).rejects.toMatchObject({
      why: 'offline',
    });
  });
});

describe('a room kept in the member\u2019s project', () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(async () => {
    await leave();
    window.history.replaceState(null, '', '/');
  });

  /** A stand-in for the two routes, with the revision rule of the real one. */
  const account = () => {
    const box = {
      room: null as Project | null,
      revision: 0,
      puts: 0,
      refuse: null as null | [number, string],
    };
    const answer = (status: number, body: unknown) =>
      Promise.resolve(new Response(JSON.stringify(body), { status }));
    const fetcher = ((_url: string, init: RequestInit) => {
      const row = {
        project_id: '66666666-6666-4666-8666-666666666666',
        plan_id: '55555555-5555-4555-8555-555555555555',
        saved_at: '2026-12-27T03:00:00.000Z',
      };
      if (box.refuse)
        return answer(box.refuse[0], { error: { code: box.refuse[1], message: 'x' } });
      if (init.method !== 'PUT')
        return answer(200, {
          ...row,
          revision: box.revision,
          project: box.room,
          plan_edited: true,
        });
      const sent = JSON.parse(init.body as string) as { project: Project; revision: number | null };
      if ((sent.revision ?? 0) !== box.revision)
        return answer(409, { error: { code: 'DESIGN_VERSION_CONFLICT', message: 'x' } });
      box.puts++;
      box.room = sent.project;
      return answer(200, { ...row, revision: ++box.revision });
    }) as typeof fetch;
    return { box, fetcher };
  };
  const text = () => document.body.textContent ?? '';
  const made = () => work(null, { do: 'start', words: startWords(START) });

  it('offers a guest to sign in, and says nothing of accounts while they are off', async () => {
    window.localStorage.setItem('tatva-room-1', JSON.stringify((await made()).project));
    await show(<RoomPage engine={engine} account />);
    expect(text()).toMatch(/Kept in this browser only\. *Sign in to keep it in your projects/);
    await leave();
    await show(<RoomPage engine={engine} signedIn />);
    expect(text()).not.toMatch(/projects/);
  }, 20_000);

  it('moves from the browser to the project when asked, then keeps every change', async () => {
    const { box, fetcher } = account();
    window.localStorage.setItem('tatva-room-1', JSON.stringify((await made()).project));
    await show(<RoomPage engine={engine} account signedIn fetcher={fetcher} />);
    expect(box.puts).toBe(0);
    await press('Keep in my projects');
    await until(() => text().includes('Kept in your projects.'));
    expect(loadRoom(window.localStorage)).toBeNull();
    expect(window.location.search).toBe(`?room=${box.room!.id}`);

    await press('Make the wardrobe 1 ft narrower');
    await press('Make this change', await until(dialog));
    await until(() => box.room?.versions.length === 2);
    expect(loadRoom(window.localStorage)).toBeNull();

    box.revision = 40;
    await press('Open version 1');
    await until(() => text().includes('changed on another device'));
    await press('Open the newer room');
    await until(() => text().includes('Kept in your projects.'));
    expect(text()).toMatch(/also changed in Plan Studio/);

    box.refuse = [503, 'SERVICE_UNAVAILABLE'];
    await press('Open version 1');
    await until(() => text().includes('not kept yet'));
    box.refuse = null;
    await press('Keep it now');
    await until(() => box.room?.current === 1);
    await until(() => text().includes('Kept in your projects.'));
  }, 60_000);

  it('leaves the room in the browser when it could not be kept', async () => {
    const { box, fetcher } = account();
    window.localStorage.setItem('tatva-room-1', JSON.stringify((await made()).project));
    box.refuse = [503, 'SERVICE_UNAVAILABLE'];
    await show(<RoomPage engine={engine} account signedIn fetcher={fetcher} />);
    await press('Keep in my projects');
    await until(() => text().includes('still in this browser'));
    expect(loadRoom(window.localStorage)).not.toBeNull();
  }, 20_000);

  it('opens one by its address, or says why not', async () => {
    const { box, fetcher } = account();
    const { project } = await made();
    [box.room, box.revision] = [project, 3];
    await show(<RoomPage engine={engine} account signedIn room={project.id} fetcher={fetcher} />);
    await until(price);
    expect(text()).toMatch(/Kept in your projects/);
    await leave();
    box.refuse = [401, 'UNAUTHENTICATED'];
    await show(<RoomPage engine={engine} account room={project.id} fetcher={fetcher} />);
    await until(() => text().includes('Sign in to open your room'));
    const next = document.querySelector('a')!.getAttribute('href');
    expect(next).toBe(`/sign-in?next=${encodeURIComponent(`/studio/room?room=${project.id}`)}`);
  }, 20_000);
});

describe('the room page', () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(leave);

  const open = async () => {
    await show(<RoomPage engine={engine} />);
    await type('Width, feet', '12');
    await type('Length, feet', '14');
    await press('Study table');
    await press('Space for books');
    await press('Make my plan');
    await until(price);
  };

  it('asks for the sizes before it starts', async () => {
    await show(<RoomPage engine={engine} />);
    await press('Make my plan');
    expect(document.body.textContent?.match(/Add the feet/g)).toHaveLength(2);
    expect(window.localStorage.length).toBe(0);
  });

  it('shows a change first, makes it only on a yes, and goes back to the version before', async () => {
    await open();
    const before = price();
    await press('Make the wardrobe 1 ft narrower');
    const sheet = await until(dialog);
    expect(sheet.textContent).toMatch(/Nothing has changed yet/);
    expect(sheet.textContent).toMatch(/7 ft 10 in \(2,400 mm\) to 6 ft 11 in \(2,100 mm\)/);
    expect(sheet.textContent).toMatch(/Study table/);
    await press('Not now', sheet);
    await until(() => !dialog());
    expect(price()).toBe(before);
    expect(loadRoom(window.localStorage)!.versions).toHaveLength(1);

    await press('Make the wardrobe 1 ft narrower');
    const again = await until(dialog);
    const total = /New total (Rs\u00a0[\d,]+)/.exec(again.textContent ?? '')![1];
    expect(total).not.toBe(before);
    await press('Make this change', again);
    await until(() => !dialog());
    expect(price()).toBe(total);
    await press('Open version 1');
    await until(() => price() === before);

    // Another of the plans on offer is kept as one more version, and is not offered twice.
    const other = document.querySelector<HTMLElement>('[aria-label^="Show the plan"]')!;
    const name = other.getAttribute('aria-label')!;
    await act(() => Promise.resolve(other.click()));
    await until(() => loadRoom(window.localStorage)?.versions.length === 3);
    expect(document.querySelector(`[aria-label="${name}"]`)).toBeNull();
  }, 60_000);

  it('opens the same room again, and says so when a step fails', async () => {
    await open();
    const before = price();
    await leave();
    const broken: Engine = { run: () => Promise.reject(new Error('x')) };
    await show(<RoomPage engine={broken} />);
    expect(price()).toBe(before);
    await press('Change to sliding doors');
    await until(() => document.querySelector('[role="alert"]'));
    expect(document.querySelector('[role="alert"]')!.textContent).toMatch(/Nothing was changed/);
  }, 30_000);
});

describe('a look chosen from pictures', () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(leave);
  const kept = () => loadRoom(window.localStorage)!;
  const see = async () => {
    const r = await work(null, { do: 'start', words: startWords(START) });
    window.localStorage.setItem('tatva-room-1', JSON.stringify(r.project));
  };
  const view = async (name: string) => {
    const tab = [...document.querySelectorAll('[aria-label="Ways to see this room"] *')].find(
      (x) => !x.children.length && x.textContent === name,
    ) as HTMLElement;
    await act(() => Promise.resolve(tab.click()));
  };

  it('is not there while its switch is off', async () => {
    await see();
    await show(<RoomPage engine={engine} />);
    expect(document.querySelector('[aria-label="Ways to see this room"]')!.textContent).toBe(
      'Plan3D',
    );
  }, 20_000);

  it('labels every picture, asks through the change sheet and shows the look on the room', async () => {
    await see();
    const jobs: RoomJob[] = [];
    const watched: Engine = { run: (p, job) => (jobs.push(job), work(p, job)) };
    await show(<RoomPage engine={watched} looks />);
    const before = price();
    await view('Look');
    const pictures = [...document.querySelectorAll('figure')];
    expect(pictures).toHaveLength(BEDROOM_LOOKS.flatMap((l) => l.pictures).length);
    for (const f of pictures) {
      const label = f.querySelector('figcaption [data-honesty-kind="ai_concept"]')!;
      expect(label.querySelector('svg')).not.toBeNull();
      expect(label.querySelector('span:not(.visually-hidden)')!.textContent).toBe(
        LOOK_PICTURE_LABEL,
      );
      expect(f.querySelector('img')!.alt).not.toBe('');
    }

    const walnut = document.querySelector('section[aria-labelledby="look-walnut-grey"]')!;
    await press('See it in my room', walnut);
    const sheet = await until(dialog);
    expect(jobs).toEqual([{ do: 'look', look: 'walnut-grey' }]);
    await until(() => sheet.textContent?.includes('Your measured room with this look'));
    expect(sheet.textContent).toMatch(/Nothing has changed yet/);
    expect(sheet.textContent).toMatch(/Floor: Not chosen to/);
    expect(sheet.textContent).toMatch(/A new floor is not in this price/);
    expect(sheet.textContent).toMatch(/stays in its place, at the same size/);
    expect(price()).toBe(before);
    expect(kept().versions).toHaveLength(1);

    const total = /New total (Rs\u00a0[\d,]+)/.exec(sheet.textContent ?? '')![1];
    await press('Make this change', sheet);
    await until(() => !dialog());
    expect(price()).toBe(total);
    expect(kept().versions).toHaveLength(2);
    await until(() => document.body.textContent?.includes('Your room in 3D, version 2'));
    await view('Look');
    expect(
      document.querySelector('section[aria-labelledby="look-walnut-grey"]')!.textContent,
    ).toMatch(/In your room now/);
  }, 60_000);

  it('shuts on a no without waiting, and does what is asked next once the answer is back', async () => {
    await see();
    let answer = () => {};
    const slow: Engine = {
      run: async (p, job) => {
        if (job.do === 'drop') await new Promise<void>((go) => (answer = go));
        return work(p, job);
      },
    };
    await show(<RoomPage engine={slow} looks />);
    await view('Look');
    await press('See it in my room');
    await press('Not now', await until(dialog));
    expect(dialog()).toBeNull();
    // A picture asks for its look, as the button does.
    const picture = document.querySelector<HTMLElement>(
      'section[aria-labelledby="look-walnut-grey"] img',
    )!;
    await act(() => Promise.resolve(picture.click()));
    expect(dialog()).toBeNull();
    await act(() => Promise.resolve(answer()));
    await until(dialog);
    expect(kept().versions).toHaveLength(1);
  }, 30_000);

  it('changes nothing on a no', async () => {
    await see();
    await show(<RoomPage engine={engine} looks />);
    const before = price();
    await view('Look');
    await press('See it in my room');
    await press('Not now', await until(dialog));
    await until(() => !dialog());
    expect(price()).toBe(before);
    expect(kept().versions).toHaveLength(1);
  }, 30_000);
});

describe('who answered', () => {
  const kept = async () => (await work(null, { do: 'start', words: startWords(START) })).project;
  const answers = (live: NonNullable<room.Reply['live']>): Engine => ({
    run: async (p, job) => {
      const r = await work(p, job);
      return { ...r, reply: { ...r.reply, live } };
    },
  });
  beforeEach(async () => localStorage.setItem('tatva-room-1', JSON.stringify(await kept())));
  afterEach(leave);
  const say = async () => {
    await until(price);
    await press('Make the wardrobe 1 ft narrower');
    await until(dialog);
  };

  it('says nothing when Tatva AI answered, and why when the built-in reader did', async () => {
    await show(<RoomPage engine={answers('used')} />);
    await say();
    expect(document.body.textContent).not.toMatch(/built-in reader/);
    await leave();
    await show(<RoomPage engine={answers('limit')} />);
    await say();
    expect(document.body.textContent).toMatch(/reached its limit for now, so the built-in/);
  }, 40_000);

  it('says what is sent before a person agrees, and asks no more after "Not now"', async () => {
    const sent: string[] = [];
    const notice = crypto.randomUUID();
    const fetcher = ((url: string, init?: RequestInit) => {
      sent.push(`${init?.method ?? 'GET'} ${url.replace(/^.*\/api\/v1/, '')}`);
      return Promise.resolve(
        Response.json({
          enabled: true,
          paused: false,
          consent: { required: true, given_at: null, notice_id: notice, notice_version: '1' },
          active_run_id: null,
          capabilities: {},
          data_processing_regions: [],
        }),
      );
    }) as typeof fetch;
    await show(<RoomPage engine={answers('consent')} fetcher={fetcher} />);
    await say();
    await press('Let Tatva AI read what I write');
    expect(document.body.textContent).toMatch(/this room, its prices and what you wrote/);
    expect(sent.filter((x) => /consent|status/.test(x))).toEqual([]);
    await press('Agree and continue');
    await until(() => sent.some((x) => x === 'GET /ai/status') || null);
    // The stand-in's answer to the second call is no consent, so nothing is claimed.
    await until(() => document.querySelector('[role="alert"]'));
    expect(sent).toContain('POST /me/consents');
    expect(document.body.textContent).not.toMatch(/Thank you/);
    await press('Not now');
    expect(document.body.textContent).not.toMatch(/Tatva AI read/);
  }, 40_000);
});

describe('a realistic picture of the room', () => {
  const NONE = { state: 'none', file_id: null, note: '', added: [], left: 3, full: false, designs: [] }; // prettier-ignore
  const FILE = '00000000-0000-4000-8000-00000000f11e';
  const note = 'For the look only. Not in your plan and not in the price:';
  const READY = { ...NONE, state: 'ready', file_id: FILE, note, added: ['curtains', 'a rug'] };
  const kept = async () => (await work(null, { do: 'start', words: startWords(START) })).project;
  let asked: { make: boolean; finish: string }[] = [];
  /** Answers each ask in turn, and the last one again. */
  const serve = (...answers: (object | string)[]) =>
    ((url: string, init?: RequestInit) => {
      if (!url.endsWith('/room/picture')) return Promise.resolve(Response.json({}));
      asked.push(JSON.parse(init!.body as string) as (typeof asked)[number]);
      const a = answers[Math.min(asked.length, answers.length) - 1]!;
      return Promise.resolve(
        typeof a === 'string'
          ? Response.json({ error: { code: a, message: '', details: {} } }, { status: 403 })
          : Response.json(a),
      );
    }) as typeof fetch;
  const open = async (fetcher: typeof fetch, signedIn = true) => {
    await show(<RoomPage engine={engine} picture signedIn={signedIn} fetcher={fetcher} />);
    await until(price);
  };
  const tab = () =>
    [...document.querySelectorAll<HTMLElement>('label, button')].find(
      (x) => x.textContent === 'Picture',
    );
  const see = () => act(() => Promise.resolve(tab()!.click()));
  beforeEach(async () => {
    asked = [];
    localStorage.setItem('tatva-room-1', JSON.stringify(await kept()));
  });
  afterEach(leave);

  it('is offered to signed-in people only', async () => {
    await open(serve(NONE), false);
    expect(tab()).toBeUndefined();
    expect(asked).toEqual([]);
  });

  it('is made only on a press, and shown with what is only for the look', async () => {
    await open(serve(NONE, READY));
    expect(asked).toEqual([]);
    await see();
    await until(() => document.body.textContent?.includes('3 pictures left'));
    expect(asked.map((a) => a.make)).toEqual([false]);
    await press('Make the picture');
    const img = await until(() => document.querySelector('figure img'));
    expect(asked.map((a) => a.make)).toEqual([false, true]);
    expect(img.getAttribute('src')).toBe(`/api/v1/files/${FILE}?variant=display`);
    const words = document.querySelector('figcaption')!.textContent;
    expect(words).toContain(ROOM_PICTURE_LABEL);
    expect(words).toContain(`${note} curtains, a rug.`);
  }, 40_000);

  it('asks for a yes to Tatva AI, and says what is sent', async () => {
    await open(serve(NONE, 'AI_CONSENT_REQUIRED'));
    await see();
    await until(() => document.body.textContent?.includes('Make the picture'));
    await press('Make the picture');
    await until(() => document.body.textContent?.includes('a drawing of this room'));
    await press('Not now');
    button('Make the picture');
  }, 40_000);

  it('says why when there is none to make or it failed', async () => {
    await open(serve({ ...NONE, state: 'failed' }));
    await see();
    await until(() => document.querySelector('[role="alert"]'));
    button('Try again');
    await leave();
    asked = [];
    await open(serve({ ...NONE, state: 'closed', left: null }));
    await see();
    await until(() => document.body.textContent?.includes('open to a few people first'));
    await leave();
    asked = [];
    await open(serve({ ...NONE, left: 0 }));
    await see();
    await until(() => document.body.textContent?.includes('used your Tatva AI pictures'));
    expect(button('Make the picture').getAttribute('aria-disabled')).toBe('true');
  }, 40_000);
});

describe('a realistic picture of a design', () => {
  const FILE = '00000000-0000-4000-8000-00000000f11e';
  const note = 'For the look only. Not in your plan and not in the price:';
  const NONE = { state: 'none', file_id: null, note: '', added: [], left: 2, full: false, designs: [] }; // prettier-ignore
  const one = (state: string, title = 'Example two') => ({
    title,
    state,
    file_id: state === 'ready' ? FILE : null,
    note,
    added: ['curtains'],
  });
  let asked: RoomPictureAsk[] = [];
  let forAll = false;
  const serve = (...answers: (object | string)[]) =>
    ((url: string, init?: RequestInit) => {
      if (url.endsWith('/room/designs'))
        return Promise.resolve(Response.json({ ...DESIGNS, ...(forAll && { pictures: true }) }));
      if (!url.endsWith('/room/picture')) return Promise.resolve(Response.json({}));
      asked.push(JSON.parse(init!.body as string) as RoomPictureAsk);
      const a = answers[Math.min(asked.length, answers.length) - 1]!;
      return Promise.resolve(
        typeof a === 'string'
          ? Response.json({ error: { code: a, message: '', details: {} } }, { status: 403 })
          : Response.json(a),
      );
    }) as typeof fetch;
  const open = async (fetcher: typeof fetch, signedIn = true) => {
    await show(<RoomPage engine={engine} designs picture signedIn={signedIn} fetcher={fetcher} />);
    await until(price);
    const tabs = [...document.querySelectorAll<HTMLElement>('label, button')];
    // One place for pictures: beside the designs.
    expect(tabs.some((x) => x.textContent === 'Picture')).toBe(false);
    await act(() => Promise.resolve(tabs.find((x) => x.textContent === 'Look')!.click()));
    await until(() => document.body.textContent?.includes('Example two'));
  };
  const buttons = () => [
    ...document.querySelectorAll<HTMLButtonElement>('button[aria-label^="See it as a real picture"]'),
  ]; // prettier-ignore
  const second = () => act(() => Promise.resolve(buttons()[1]!.click()));
  const text = () => document.body.textContent ?? '';
  beforeEach(async () => {
    asked = [];
    forAll = false;
    const kept = (await work(null, { do: 'start', words: startWords(START) })).project;
    localStorage.setItem('tatva-room-1', JSON.stringify(kept));
  });
  afterEach(leave);

  it('is made of the design that was pressed, once, and named with what is only for the look', async () => {
    await open(serve(NONE, { ...NONE, left: 1, designs: [one('making')] }));
    await until(() => buttons().length === 3);
    expect(asked.map((a) => a.make)).toEqual([false]);
    expect(text()).toContain('You can have 2 more pictures for now.');
    await second();
    await until(() => text().includes('making the picture of “Example two”'));
    expect(asked[1]).toMatchObject({
      make: true,
      design: { pick: 1, title: 'Example two', round: 0, words: '', budget_paise: 30_000_000 },
    });
    expect(buttons().every((b) => b.getAttribute('aria-disabled') === 'true')).toBe(true);
    await leave();
    asked = [];
    // Opened again, the picture is there without a press.
    await open(serve({ ...NONE, left: 1, designs: [one('ready'), one('failed', 'Another')] }));
    const img = await until(() => document.querySelector(`img[src*="${FILE}"]`));
    expect(img.getAttribute('alt')).toBe('Tatva AI picture of your room as “Example two”');
    expect(img.closest('figure')!.textContent).toContain(ROOM_PICTURE_LABEL);
    expect(img.closest('figure')!.textContent).toContain(`${note} curtains.`);
    expect(text()).toContain('could not be made, and it was not counted');
    expect(asked.map((a) => a.make)).toEqual([false]);
  }, 40_000);

  it('asks for a yes to Tatva AI first, and stops when none are left', async () => {
    await open(serve(NONE, 'AI_CONSENT_REQUIRED'));
    await until(() => buttons().length === 3);
    await second();
    await until(() => text().includes('a drawing of this room in the design you chose'));
    await press('Not now');
    expect(text()).not.toContain('What is sent');
    for (const [now, said] of [
      [{ ...NONE, left: 0 }, 'You have had all your pictures for now.'],
      [{ ...NONE, full: true }, 'Please come back tomorrow.'],
    ] as const) {
      await leave();
      asked = [];
      await open(serve(now));
      await until(() => text().includes(said));
      expect(buttons().every((b) => b.getAttribute('aria-disabled') === 'true')).toBe(true);
    }
  }, 40_000);

  it('shows nothing to a person it is not open to, and the way in to a guest when it is', async () => {
    await open(serve({ ...NONE, state: 'closed', left: null }));
    await until(() => asked.length === 1);
    expect(buttons()).toEqual([]);
    await leave();
    asked = [];
    await open(serve(NONE), false);
    expect(text()).not.toContain('Sign in to see it');
    await leave();
    forAll = true;
    await open(serve(NONE), false);
    // What was shown before is not worked out again by itself.
    await press('Show designs');
    await until(() => text().includes('Sign in to see it'));
    expect(
      document.querySelectorAll('a[href="/sign-in?next=/studio/room"]').length,
    ).toBeGreaterThan(2);
    expect(text()).toContain('Sign in to see it as a real picture');
    expect(asked).toEqual([]);
  }, 40_000);

  it('offers ideas by Tatva AI beside the designs, written on a press, each with its picture', async () => {
    const id = '00000000-0000-4000-8000-0000000000dd';
    const idea = (pick: number, title: string) => ({ pick, title, leads: 'a very large quilt', why: ['it is calm'], colours: ['pale pink'], things: [], care: [] }); // prettier-ignore
    const answers: object[] = [
      { state: 'consent', id: null, ideas: [] },
      { state: 'ready', id, ideas: [idea(0, 'After rain'), idea(2, 'Two readers')] },
    ];
    const words: string[] = [];
    const rest = serve(NONE, { ...NONE, left: 1, designs: [one('making', 'Two readers')] });
    const fetcher = ((url: string, init?: RequestInit) => {
      if (url.endsWith('/room/ideas')) {
        words.push((JSON.parse(init!.body as string) as { words: string }).words);
        return Promise.resolve(Response.json(answers[words.length - 1]));
      }
      return rest(url, init);
    }) as typeof fetch;
    await show(<RoomPage engine={engine} designs furnish picture ideas signedIn fetcher={fetcher} />); // prettier-ignore
    await until(price);
    const tabs = [...document.querySelectorAll<HTMLElement>('label, button')];
    await act(() => Promise.resolve(tabs.find((x) => x.textContent === 'Look')!.click()));
    await until(() => text().includes('Ideas by Tatva AI'));
    await press('Ideas by Tatva AI');
    // Opening it asks nobody, and the designs make room.
    expect(words).toEqual([]);
    expect(text()).not.toContain('Example two');
    await press('Light and calm');
    await until(() => text().includes('your words about this room'));
    await press('Not now');
    await press('Light and calm');
    await until(() => text().includes('Two readers'));
    expect(words).toEqual(['Light and calm', 'Light and calm']);
    expect(text()).toContain(ROOM_IDEAS_LINE);
    await second();
    await until(() => text().includes('making the picture of “Two readers”'));
    expect(asked.at(-1)).toMatchObject({
      make: true,
      design: { ideas: id, pick: 2, title: 'Two readers', words: 'Light and calm', round: 0 },
    });
    // The designs are still there.
    await press('Colours and cloth');
    expect(text()).toContain('Example two');
  }, 40_000);
});

describe('three designs for the look of the room', () => {
  const kept = async () => (await work(null, { do: 'start', words: startWords(START) })).project;
  let asked: RoomDesignsAsk[] = [];
  let answer: () => Response = () => Response.json(DESIGNS);
  const fetcher = ((url: string, init?: RequestInit) => {
    if (!url.endsWith('/room/designs')) return Promise.resolve(Response.json({}));
    asked.push(JSON.parse(init!.body as string) as RoomDesignsAsk);
    return Promise.resolve(answer());
  }) as typeof fetch;
  const open = async () => {
    await show(<RoomPage engine={engine} designs fetcher={fetcher} />);
    await until(price);
    const tab = [...document.querySelectorAll<HTMLElement>('label, button')].find(
      (x) => x.textContent === 'Look',
    )!;
    await act(() => Promise.resolve(tab.click()));
  };
  const cards = () => document.querySelectorAll('section[aria-labelledby="room-designs"] h3');
  beforeEach(async () => {
    asked = [];
    answer = () => Response.json(DESIGNS);
    localStorage.setItem('tatva-room-1', JSON.stringify(await kept()));
  });
  afterEach(leave);

  it('shows them with colours, reasons and what is not known, and changes nothing', async () => {
    await open();
    await until(() => cards().length === 3);
    expect(asked).toEqual([
      expect.objectContaining({ words: '', round: 0, budget_paise: 30_000_000 }),
    ]);
    const all = document.body.textContent;
    for (const said of [
      'Walls: moss',
      'Moss walls. An example reason.',
      'It is darker than you asked for.',
      'A lamp by the bed, about 400 lumens.',
      'The floor is not recorded.',
      ROOM_DESIGN_LINE,
    ])
      expect(all).toContain(said);
    expect(document.querySelector('img[alt="Drawing of your room as “Example one”"]')).toBeTruthy();
    expect(loadRoom(window.localStorage)!.versions).toHaveLength(1);
  }, 40_000);

  it('asks again in the person’s words, for others, and after a failure', async () => {
    await open();
    await until(() => cards().length === 3);
    await press('Show three others');
    await until(() => asked.length === 2);
    await until(() => button('Deep and quiet').disabled === false);
    await press('Deep and quiet');
    await until(() => asked.length === 3);
    await until(() => button('Deep and quiet').disabled === false);
    expect(asked.map((a) => [a.words, a.round])).toEqual([['', 0], ['', 1], ['Deep and quiet', 0]]); // prettier-ignore
    answer = () =>
      Response.json({ error: { code: 'RATE_LIMITED', message: '', details: {} } }, { status: 429 });
    await press('Show three others');
    await until(() => document.querySelector('[role="alert"]'));
    expect(document.body.textContent).toContain('Wait a minute');
    // What was there stays, and trying again asks the same.
    expect(cards()).toHaveLength(3);
    answer = () => Response.json(DESIGNS);
    await press('Try again');
    await until(() => !document.querySelector('[role="alert"]'));
    expect(asked.slice(-2).map((a) => [a.words, a.round])).toEqual([['Deep and quiet', 1], ['Deep and quiet', 1]]); // prettier-ignore
  }, 40_000);

  it('designs furniture and ceiling too when that is on, beside the plain designs', async () => {
    const chip = (name: string) => [...document.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')].find((b) => b.textContent === name); // prettier-ignore
    await show(<RoomPage engine={engine} designs furnish fetcher={fetcher} />);
    await until(price);
    const tab = [...document.querySelectorAll<HTMLElement>('label, button')].find((x) => x.textContent === 'Look')!; // prettier-ignore
    await act(() => Promise.resolve(tab.click()));
    await until(() => cards().length === 3 && !chip('Furniture and ceiling too')!.disabled);
    expect(chip('Colours and cloth')!.getAttribute('aria-pressed')).toBe('true');
    answer = () =>
      Response.json({
        ...DESIGNS,
        designs: DESIGNS.designs.map((d) => ({
          ...d,
          pieces: [{ what: 'a made-up table', size_mm: { width: 1200, depth: 600, height: 740 }, why: ['room for the knees'] }], // prettier-ignore
          surfaces: [{ where: 'Ceiling', what: 'made-up beams' }],
        })),
      });
    await act(() => Promise.resolve(chip('Furniture and ceiling too')!.click()));
    await until(() => document.body.textContent?.includes(ROOM_FURNISH_LINE));
    expect(asked.map((a) => a.furnish)).toEqual([undefined, true]);
    for (const said of [
      '1,200 × 600 × 740 mm',
      'A made-up table. Room for the knees.',
      'Made-up beams.',
    ])
      expect(document.body.textContent).toContain(said);
  }, 40_000);

  it('says so when a room cannot be designed', async () => {
    answer = () => Response.json({ designs: [], open: [] });
    await open();
    await until(() => document.body.textContent?.includes('cannot be designed yet'));
  }, 40_000);
});
