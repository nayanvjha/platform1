// @vitest-environment jsdom
import { FEATURE_FLAGS, type AppFeatures } from '@tatva/contracts';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { communityView, homesFilters } from '@/lib/community-homes';
import { siteFeaturesFrom } from '@/lib/site-features';

/** PT-09 on the web. Every name and word is a TEST FIXTURE. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Reply = { ok: boolean; status: number; data?: unknown; code?: string; details?: object };
type Init = { method?: string; body?: unknown; headers?: Record<string, string> };
const memberFetch = vi.fn<(path: string, schema: unknown, init?: Init) => Promise<Reply>>();
const session = { on: true };
vi.mock('@/lib/member-api', () => ({
  memberFetch: (path: string, schema: unknown, init?: Init) => memberFetch(path, schema, init),
  csrfToken: () => (session.on ? 'csrf' : null),
}));
const { AskForm, HomeStoryFollow, HomeStoryProvider, PhotoAsk } = await import('./HomeStory');
const { FollowingFeed } = await import('./FollowingFeed');
const { PublicationView } = await import('../publications/PublicationView');
const { MyQuestions, ProQuestions } = await import('./Questions');

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const PRO = { id: id(50), slug: 'oakline-test', display_name: 'Oakline Test', is_sample: false };
const IMG = { id: id(301), alt: 'Photo 1', src: '/images/x/thumb' };
const image = { file_id: id(901), url: 'https://img.test/1.jpg', alt: 'Photo 1' };
const story = (n: number) => ({
  project_id: id(n),
  title: `Home ${n}`,
  room_type: 'kitchen',
  city_slug: 'gurugram',
  area: null,
  published_at: `2026-12-${String(n).padStart(2, '0')}T00:00:00.000Z`,
  cover: image,
  photo_count: 1,
  professional: PRO,
});
const base = {
  status: 'waiting',
  question: 'Which laminate is this?',
  question_held: false,
  photo: { image_id: id(301), project_id: id(1), project_title: 'Home 1', image },
  answer: null,
  answer_held: false,
  answer_public: false,
  decline_reason: null,
  asked_at: '2026-12-20T05:00:00.000Z',
  expires_at: '2026-12-23T05:00:00.000Z',
  answered_at: null,
};
const mine = (n: number, over = {}) => ({
  ...base,
  id: id(n),
  professional: PRO,
  offer_consultation: false,
  ...over,
});
const forPro = (n: number, over = {}) => ({
  ...base,
  id: id(n),
  asker_first_name: 'Asha',
  publish_wished: false,
  ...over,
});
const state = (over = {}) => ({
  project_id: id(1),
  professional: PRO,
  following: false,
  can_follow: true,
  ask: 'ask',
  ...over,
});

let host: HTMLDivElement;
let root: Root;
const flush = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
const show = async (ui: ReactNode) => {
  act(() => root.render(ui));
  await flush();
};
/** Answers by "METHOD /start-of-path"; anything else is an empty list. */
const serve = (routes: Record<string, Reply | object>) =>
  memberFetch.mockImplementation((path, _s, init) => {
    const hit = Object.entries(routes).find(([k]) => {
      const [m, p] = k.split(' ') as [string, string];
      return (init?.method ?? 'GET') === m && path.startsWith(p);
    })?.[1];
    if (hit && 'ok' in hit) return Promise.resolve(hit);
    return Promise.resolve({
      ok: true,
      status: 200,
      data: hit ?? { data: [], next_cursor: null },
    });
  });
const no = (status: number, code: string, details = {}): Reply => ({
  ok: false,
  status,
  code,
  details,
});
const calls = (method: string, start: string) =>
  memberFetch.mock.calls.filter(
    ([p, , i]) => (i?.method ?? 'GET') === method && p.startsWith(start),
  );
const button = (name: string) =>
  [...document.querySelectorAll('button')].find((b) =>
    (b.getAttribute('aria-label') ?? b.textContent ?? '').startsWith(name),
  )!;
const click = async (el: HTMLElement) => {
  act(() => el.click());
  await flush();
};
const type = (words: string) => {
  const el = document.querySelector('textarea')!;
  const value = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!;
  act(() => {
    value.set!.call(el, words);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
const text = () => document.body.textContent ?? '';

beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  memberFetch.mockReset();
  session.on = true;
  window.localStorage.clear();
  serve({});
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('the switches', () => {
  const env = { WEB_MEMBER_SIGNIN: 'on' };
  const flags = (on: string[]): AppFeatures => ({
    flags: Object.fromEntries(
      FEATURE_FLAGS.map((f) => [f.id, { state: on.includes(f.id) ? 'on' : 'off', missing: [] }]),
    ),
  });
  const keys = ['communityFollows', 'photoQuestions', 'photoAnswersPublic'] as const;
  const read = (on: string[]) => {
    const f = siteFeaturesFrom(flags(on), env);
    return keys.filter((k) => k in f);
  };

  it('add their keys only while on, and publishing needs questions and its own switch', () => {
    expect(read(['web_member_shell'])).toEqual([]);
    expect(read(['mvx_community_follows', 'mvx_photo_questions'])).toEqual([]);
    expect(read(['web_member_shell', 'mvx_community_follows'])).toEqual(['communityFollows']);
    expect(read(['web_member_shell', 'mvx_photo_answers_public'])).toEqual([]);
    expect(read(['web_member_shell', 'mvx_photo_questions', 'mvx_photo_answers_public'])).toEqual([
      'photoQuestions',
      'photoAnswersPublic',
    ]);
  });

  it('off: an address opens only what it did before', () => {
    expect(communityView('questions', {})).toBe('professionals');
    expect(communityView('projects', {})).toBe('projects');
    expect(communityView(undefined, { communityFollows: true })).toBe('homes');
    expect(communityView('questions', { communityFollows: true })).toBe('homes');
    expect(communityView('questions', { communityFollows: true, photoQuestions: true })).toBe(
      'questions',
    );
  });

  it('a filter the API would refuse is dropped', () => {
    expect(homesFilters({ city: 'gurugram', room: 'castle', style: '<b>', segment: 'x' })).toEqual({
      city: 'gurugram',
    });
  });
});

describe('a home story', () => {
  const page = (over = {}, answersPublic = false) => {
    serve({ 'GET /community/homes/': state(over), 'GET /portfolio-images/': { data: [] } });
    return show(
      <HomeStoryProvider projectId={id(1)} consult answersPublic={answersPublic}>
        <HomeStoryFollow />
        <PhotoAsk image={IMG} lookHref="/look" />
      </HomeStoryProvider>,
    );
  };

  it('shows the one control the server picked', async () => {
    await page();
    expect(button('Ask about this photo')).toBeTruthy();
    expect(document.querySelector('a')).toBeNull();
    act(() => root.unmount());
    root = createRoot(host);
    await page({ ask: 'consultation' });
    expect(document.querySelector('a')!.getAttribute('href')).toContain(
      '/professionals/oakline-test/enquire',
    );
    expect(button('Ask about')).toBeUndefined();
  });

  it('follows at once and goes back, with the reason, when refused', async () => {
    await page();
    let answer: (r: Reply) => void = () => undefined;
    memberFetch.mockImplementationOnce(() => new Promise((r) => (answer = r)));
    act(() => button('Follow Oakline').click());
    expect(button('Following Oakline Test')).toBeTruthy();
    answer(no(409, 'FOLLOW_LIMIT_REACHED', { limit: 200 }));
    await flush();
    expect(button('Follow Oakline Test')).toBeTruthy();
    expect(text()).toContain('You can follow up to 200.');
  });

  it('reads published answers only while the public switch is on', async () => {
    await page();
    expect(calls('GET', '/portfolio-images/')).toHaveLength(0);
    act(() => root.unmount());
    root = createRoot(host);
    await page({}, true);
    expect(calls('GET', '/portfolio-images/')).toHaveLength(1);
  });
});

describe('following a published board (PT-09 FR-4)', () => {
  const page = (kind: 'board' | 'ai_concept' = 'board', canFollow = true) =>
    show(
      <PublicationView
        canFollow={canFollow}
        data={{
          id: id(70),
          kind,
          title: 'Calm living room',
          display_name: 'Asha K.',
          published_at: '2026-12-19T06:30:00.000Z',
          items: [],
        }}
      />,
    );
  const following = (boards: object[] = []) => ({
    'GET /community/following': { data: [], next_cursor: null, professionals: [], boards },
    'GET /publications': { data: [] },
    'PUT /follows/board/': { kind: 'board', id: id(70), following: true },
  });

  it('follows the board, and stops', async () => {
    serve(following());
    await page();
    await click(button('Follow Calm living room'));
    expect(calls('PUT', `/follows/board/${id(70)}`)).toHaveLength(1);
    expect(text()).toContain('Only you can see who you follow.');
    await click(button('Following Calm living room'));
    expect(calls('DELETE', `/follows/board/${id(70)}`)).toHaveLength(1);
    expect(button('Follow Calm living room')).toBeTruthy();
  });

  it('shows a board already followed, and offers nothing on one of your own', async () => {
    serve(following([{ id: id(70), title: 'Calm living room' }]));
    await page();
    expect(button('Following Calm living room')).toBeTruthy();
    act(() => root.unmount());
    root = createRoot(host);
    serve({ ...following(), 'GET /publications': { data: [{ id: id(70) }] } });
    await page();
    expect(button('Follow')).toBeUndefined();
  });

  it('is not on a concept, nor anywhere while following is off', async () => {
    serve(following());
    await page('ai_concept');
    expect(button('Follow')).toBeUndefined();
    await page('board', false);
    expect(button('Follow')).toBeUndefined();
  });
});

describe('the ask form', () => {
  const form = (answersPublic = false) =>
    show(<AskForm image={IMG} professional={PRO} consult answersPublic={answersPublic} />);

  it('says private while the public switch is off, and shown to everyone while on', async () => {
    await form();
    expect(text()).toContain('Only Oakline Test can answer. The answer is private to you.');
    expect(text()).not.toContain('everyone');
    await form(true);
    expect(text()).toContain('Answers they publish are shown to everyone.');
  });

  it('sends once per text, keeps the words on a refusal, and says why', async () => {
    serve({
      'POST /photos/': no(429, 'QUESTION_LIMIT_REACHED', { limit: 3, retry_after_s: 7200 }),
    });
    await form();
    type('Which laminate is this?');
    await click(button('Send'));
    expect(text()).toContain('You can ask 3 questions a day. Try again in about 2 hours.');
    expect(document.querySelector('textarea')!.value).toBe('Which laminate is this?');
    serve({ 'POST /photos/': no(422, 'BLOCKED_TEXT') });
    await click(button('Send'));
    expect(text()).toContain('Take out the phone number, email or link');
    serve({ 'POST /photos/': mine(1) });
    await click(button('Send'));
    expect(text()).toContain('Your question is sent.');
    const keys = calls('POST', '/photos/').map(([, , i]) => i!.headers!['Idempotency-Key']);
    expect(keys).toHaveLength(3);
    expect(new Set(keys).size).toBe(1);
  });

  it('offers a consultation when questions are closed', async () => {
    serve({ 'POST /photos/': no(422, 'QUESTIONS_CLOSED') });
    await form();
    type('Which laminate is this?');
    await click(button('Send'));
    expect(text()).toContain('not taking questions now');
    expect(document.querySelector('a')!.textContent).toBe('Request a consultation');
  });
});

describe('Following', () => {
  it('a visitor is asked to sign in and nothing private is read', async () => {
    session.on = false;
    await show(<FollowingFeed />);
    expect(text()).toContain('Sign in to follow professionals');
    expect(memberFetch).not.toHaveBeenCalled();
  });

  it('marks as New only what came since the last visit', async () => {
    const following = (...n: number[]) => ({
      data: n.map(story),
      next_cursor: null,
      professionals: [PRO],
      boards: [],
    });
    serve({ 'GET /community/following': following(8), 'GET /me': { id: id(1) } });
    await show(<FollowingFeed />);
    expect(document.querySelectorAll('[data-testid=home-story]')).toHaveLength(1);
    expect(text()).not.toContain('NewHome');
    act(() => root.unmount());
    root = createRoot(host);
    serve({ 'GET /community/following': following(9, 8), 'GET /me': { id: id(1) } });
    await show(<FollowingFeed />);
    expect(text().match(/NewHome/g)).toHaveLength(1);
    expect(text()).not.toMatch(/follower|Boards you follow/i);
  });

  it('someone who follows only a board sees it, not "Nothing here yet", and can stop', async () => {
    const boards = [
      {
        id: id(70),
        title: 'Calm living room',
        display_name: 'Asha K.',
        published_at: '2026-12-19',
      },
    ];
    serve({
      'GET /community/following': { data: [], next_cursor: null, professionals: [], boards },
      'GET /me': { id: id(1) },
    });
    await show(<FollowingFeed />);
    expect(text()).toContain('Boards you follow');
    expect(text()).not.toContain('Nothing here yet');
    await click(button('Following Calm living room'));
    expect(calls('DELETE', `/follows/board/${id(70)}`)).toHaveLength(1);
  });
});

describe('My questions', () => {
  it('says where each stands and offers a consultation where the server does', async () => {
    serve({
      'GET /me/questions': {
        data: [
          mine(1),
          mine(2, { status: 'declined', decline_reason: 'no_time', offer_consultation: true }),
          mine(3, { status: 'expired' }),
          mine(4, { status: 'answered', answer: 'Merino.' }),
          mine(5, { status: 'answered', answer_held: true }),
        ],
        next_cursor: null,
      },
    });
    await show(<MyQuestions consult />);
    for (const w of ['Waiting', 'Declined', 'Expired', 'Answered', 'Merino.', 'answer is hidden'])
      expect(text()).toContain(w);
    expect(text().match(/Request a consultation/g)).toHaveLength(1);
    expect(text()).not.toContain('everyone');
  });
});

describe("the professional's Questions", () => {
  const open = (canPublish: boolean, post: Reply | object = forPro(1)) => {
    serve({
      'GET /professionals/me/questions': { data: [forPro(1)], next_cursor: null },
      'POST /questions/': post,
    });
    return show(<ProQuestions canPublish={canPublish} />);
  };

  it('offers no publishing, and never asks for it, while the public switch is off', async () => {
    await open(false);
    expect(calls('GET', '/professionals/me/questions?status=waiting')).toHaveLength(1);
    await click(button('Answer'));
    expect(document.querySelector('input[type=checkbox]')).toBeNull();
    expect(text()).toContain('Only the person who asked can read your answer.');
    type('Merino, matt.');
    await click(button('Send answer'));
    expect(calls('POST', `/questions/${id(1)}/answer`)[0]![2]!.body).toEqual({
      answer: 'Merino, matt.',
      publish: false,
    });
    expect(text()).toContain('Answer sent.');
  });

  it('offers it, unticked, while on', async () => {
    await open(true);
    await click(button('Answer'));
    const box = document.querySelector<HTMLInputElement>('input[type=checkbox]')!;
    expect(box.checked).toBe(false);
    await click(box);
    type('Merino, matt.');
    await click(button('Send answer'));
    expect(calls('POST', '/questions/')[0]![2]!.body).toMatchObject({ publish: true });
  });

  it('declines only with a reason, and reads the list again when it was settled elsewhere', async () => {
    await open(false, no(409, 'INVALID_STATE'));
    await click(button('Decline'));
    const dialog = document.querySelector('[role=dialog]')!;
    const submit = dialog.querySelector<HTMLButtonElement>('button[type=submit]')!;
    await click(submit);
    expect(text()).toContain('Choose a reason.');
    expect(calls('POST', '/questions/')).toHaveLength(0);
    await click(dialog.querySelector<HTMLInputElement>('input[value=no_time]')!);
    const before = calls('GET', '/professionals/me/questions').length;
    await click(submit);
    expect(text()).toContain('already closed');
    expect(calls('GET', '/professionals/me/questions')).toHaveLength(before + 1);
  });
});
