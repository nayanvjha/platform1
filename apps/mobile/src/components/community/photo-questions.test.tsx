import { act, fireEvent, screen } from '@testing-library/react-native';
import type React from 'react';
import type * as ApiModule from '@/lib/api';
import { ApiError } from '@/lib/api';
import type * as FeaturesModule from '@/lib/features';
import { resetDiscoveryCache } from '@/lib/discovery';
import { planTap } from '@/lib/push';
import { baseMe, proMe, show as renderUi } from '@/lib/testing/fixtures';
import { ProjectScreen } from '../discovery/ProjectScreen';
import { PROJECT } from '../discovery/copy';
import { ASK_PHOTO } from '../ImageViewer';
import { ProQuestionsEntry } from './ProQuestionsEntry';
import { ProQuestionsScreen } from './ProQuestionsScreen';
import { forPro, id, image, mine, page, PRO } from './pt09-fixtures';

/** PT-09 phone: the home story page, the ask sheet and the professional's Questions list. */
type Opts = { method?: string; body?: unknown; idempotencyKey?: string };
const mockRequest = jest.fn<Promise<unknown>, [string, Opts?]>();
jest.mock('@/lib/api', () => {
  const real = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...real, api: { request: (p: string, o?: Opts) => mockRequest(p, o) } };
});
const mock = { on: [] as string[], me: null as unknown };
const mockPush = jest.fn<void, unknown[]>();
jest.mock('expo-router', () => ({
  router: { push: (...a: unknown[]) => mockPush(...a), back: jest.fn(), setParams: jest.fn() },
  useLocalSearchParams: () => ({}),
  useFocusEffect: (cb: () => void) => jest.requireActual<typeof React>('react').useEffect(cb, [cb]),
}));
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({
    state: mock.me ? { kind: 'signed_in', me: mock.me } : { kind: 'signed_out' },
  }),
}));
jest.mock('@/lib/features', () => {
  const real = jest.requireActual<typeof FeaturesModule>('@/lib/features');
  const now = () => Object.fromEntries(mock.on.map((k) => [k, { state: 'on', missing: [] }]));
  return { ...real, useFeatures: now, currentFeatures: now, useFeatureSnapshot: now };
});
jest.mock('@/lib/offline-cache', () => ({
  readLaunch: () => Promise.resolve(null),
  writeLaunch: () => undefined,
  readCache: () => Promise.resolve(null),
  writeCache: jest.fn(),
  dropCache: jest.fn(),
  cacheFileName: (k: string) => k,
}));

const FOLLOWS = 'mvx_community_follows';
const QUESTIONS = 'mvx_photo_questions';
const PUBLIC = 'mvx_photo_answers_public';
const photo = (n: number) => ({
  id: id(300 + n),
  ...image(n),
  caption: null,
  crop: null,
  pair: null,
});
const project = {
  id: id(1),
  title: 'Home 1',
  room_type: 'kitchen',
  locality: null,
  year: 2026,
  description: null,
  ai_edited: false,
  first_published_at: '2026-12-01T00:00:00.000Z',
  professional: {
    id: PRO.id,
    slug: PRO.slug,
    display_name: PRO.display_name,
    primary_category: { id: id(80), slug: 'interior', name: 'Interior designer' },
  },
  images: [photo(1), photo(2)],
  cover_image_id: id(301),
  is_sample: false,
  viewer: { is_self: false, can_contact: true, contact_disabled_reason: null, reported_at: null },
};
const state = (over: object = {}) => ({
  project_id: id(1),
  professional: PRO,
  following: false,
  can_follow: true,
  ask: 'ask',
  ...over,
});
const refuse = (code: string, status: number, details = {}) =>
  new ApiError(code as never, status, 'req', details);

type Route = unknown;
const serve = (routes: Record<string, Route>) =>
  mockRequest.mockImplementation((path, o) => {
    const hit = Object.entries(routes).find(([k]) => {
      const [m, p] = k.includes(' ') ? (k.split(' ') as [string, string]) : ['GET', k];
      return (o?.method ?? 'GET') === m && path.startsWith(p);
    })?.[1];
    if (hit instanceof Error) return Promise.reject(hit);
    return Promise.resolve(hit ?? { data: [], next_cursor: null });
  });
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
const press = async (label: string | RegExp, i = 0) => {
  await act(async () => {
    fireEvent.press(screen.getAllByLabelText(label)[i]!);
    await new Promise((r) => setTimeout(r, 0));
  });
};
const calls = (method: string, start: string) =>
  mockRequest.mock.calls.filter(([p, o]) => (o?.method ?? 'GET') === method && p.startsWith(start));

const openStory = async (over: object = {}, routes: Record<string, Route> = {}) => {
  serve({
    ...routes,
    [`/portfolio-projects/${id(1)}`]: project,
    [`/projects/${id(1)}`]: project,
    '/community/homes/': state(over),
  });
  renderUi(<ProjectScreen id={id(1)} slug={PRO.slug} />);
  await settle();
  await settle();
};
const ASK = /^Ask about this photo\. /;

beforeEach(() => {
  jest.clearAllMocks();
  resetDiscoveryCache();
  mock.on = [FOLLOWS, QUESTIONS, 'mvx_consultation'];
  mock.me = baseMe;
});

describe('the home story page', () => {
  it('off: the page is as it was, and the story is not read', async () => {
    mock.on = [];
    await openStory();
    expect(screen.getAllByText('Home 1').length).toBeGreaterThan(0);
    expect(calls('GET', '/community')).toHaveLength(0);
    expect(screen.queryByTestId('story-photos')).toBeNull();
    expect(screen.queryByTestId('follow-button')).toBeNull();
  });

  it('shows the photos with one control each, picked by the server', async () => {
    await openStory();
    expect(screen.getByTestId('story-photos')).toBeTruthy();
    expect(screen.getAllByLabelText(ASK)).toHaveLength(2);
    screen.unmount();
    resetDiscoveryCache();
    await openStory({ ask: 'consultation' });
    expect(screen.queryByLabelText(ASK)).toBeNull();
    await press(/^Request a consultation\. /);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/messages/consultation/[slug]',
      params: { slug: PRO.slug },
    });
    screen.unmount();
    resetDiscoveryCache();
    await openStory({ ask: 'none' });
    expect(screen.queryByLabelText(ASK)).toBeNull();
    expect(screen.queryByLabelText(/^Request a consultation\. /)).toBeNull();
  });

  it('follows at once, and goes back with the reason when the server refuses', async () => {
    await openStory(
      {},
      {
        'PUT /follows/professional/': refuse('FOLLOW_LIMIT_REACHED', 409, { limit: 200 }),
      },
    );
    let fail: (e: Error) => void = () => undefined;
    mockRequest.mockImplementationOnce(() => new Promise((_, no) => (fail = no)));
    await press('Follow Oakline Test');
    // Before the answer arrives the button has already changed.
    expect(screen.getByLabelText(/^Following Oakline Test/)).toBeTruthy();
    await act(async () => {
      fail(refuse('FOLLOW_LIMIT_REACHED', 409, { limit: 200 }));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(screen.getByLabelText('Follow Oakline Test')).toBeTruthy();
    expect(
      screen.getByText('You can follow up to 200. Stop following one to add another.'),
    ).toBeTruthy();
  });

  it('a guest who asks or follows signs in first', async () => {
    mock.me = null;
    await openStory();
    await press(ASK);
    expect(mockPush).toHaveBeenCalledWith('/sign-in');
    expect(calls('POST', '/photos')).toHaveLength(0);
  });

  it('published answers are read only while the public switch is on', async () => {
    const answers = {
      data: [
        {
          id: id(500),
          question: 'Which stone?',
          answer: 'Kota, honed.',
          professional: PRO,
          answered_at: '2026-12-20T00:00:00.000Z',
        },
      ],
    };
    await openStory({}, { '/portfolio-images/': answers });
    expect(calls('GET', '/portfolio-images/')).toHaveLength(0);
    expect(screen.queryByText('Kota, honed.')).toBeNull();
    screen.unmount();
    resetDiscoveryCache();
    mock.on = [...mock.on, PUBLIC];
    await openStory({}, { '/portfolio-images/': answers });
    await settle();
    expect(screen.getAllByText('Kota, honed.').length).toBeGreaterThan(0);
  });
});

describe('the ask sheet', () => {
  const ask = async (words: string) => {
    fireEvent.changeText(screen.getByLabelText(/^Your question/), words);
    await press('Send');
  };

  it('says the answer is private while the public switch is off, and shown to everyone while on', async () => {
    await openStory();
    await press(ASK);
    expect(
      screen.getByText('Only Oakline Test can answer. The answer is private to you.'),
    ).toBeTruthy();
    expect(screen.queryByText(/shown to everyone/)).toBeNull();
    screen.unmount();
    resetDiscoveryCache();
    mock.on = [...mock.on, PUBLIC];
    await openStory();
    await press(ASK);
    expect(
      screen.getByText('Only Oakline Test can answer. Answers they publish are shown to everyone.'),
    ).toBeTruthy();
  });

  it('sends the question about that photo, and a retry of the same words is the same send', async () => {
    await openStory({}, { 'POST /photos/': new Error('down') });
    await press(ASK, 1);
    await ask('Which laminate is this?');
    expect(screen.getByText(/Your words are kept here/)).toBeTruthy();
    serve({ 'POST /photos/': mine(1) });
    await press('Send');
    const sent = calls('POST', '/photos/');
    expect(sent).toHaveLength(2);
    expect(sent[0]![0]).toBe(`/photos/${id(302)}/questions`);
    expect(sent[0]![1]!.body).toEqual({ question: 'Which laminate is this?' });
    expect(sent[0]![1]!.idempotencyKey).toBeTruthy();
    expect(sent[1]![1]!.idempotencyKey).toBe(sent[0]![1]!.idempotencyKey);
    expect(screen.getByText('Sent. You can find it in My questions.')).toBeTruthy();
  });

  it.each([
    [refuse('BLOCKED_TEXT', 422), 'Take out the phone number, email or link, then send it again.'],
    [
      refuse('QUESTION_LIMIT_REACHED', 429, { limit: 3, retry_after_s: 7200 }),
      'You can ask 3 questions a day. Try again in about 2 hours.',
    ],
  ])('says %s in plain words and keeps the text', async (error, words) => {
    await openStory({}, { 'POST /photos/': error });
    await press(ASK);
    await ask('Which laminate is this?');
    expect(screen.getByText(words)).toBeTruthy();
    expect(screen.getByDisplayValue('Which laminate is this?')).toBeTruthy();
  });

  it('closed: offers a consultation in the sheet and under every photo', async () => {
    await openStory({}, { 'POST /photos/': refuse('QUESTIONS_CLOSED', 422) });
    await press(ASK);
    await ask('Which laminate is this?');
    expect(screen.getByText(/not taking questions now/)).toBeTruthy();
    await press('Request a consultation');
    expect(mockPush).toHaveBeenCalledWith(
      expect.objectContaining({ pathname: '/messages/consultation/[slug]' }),
    );
    expect(screen.queryByLabelText(ASK)).toBeNull();
    expect(screen.getAllByLabelText(/^Request a consultation\. /)).toHaveLength(2);
  });
});

describe("the professional's Questions", () => {
  beforeEach(() => {
    mock.me = proMe;
  });
  const open = async (routes: Record<string, Route>) => {
    serve(routes);
    renderUi(<ProQuestionsScreen />);
    await settle();
  };
  const list = page([forPro(1), forPro(2, { question: null, question_held: true })]);

  it('off: nothing is read and there is no way in', async () => {
    mock.on = [];
    await open({});
    expect(screen.getByText('Not available yet')).toBeTruthy();
    expect(mockRequest).not.toHaveBeenCalled();
    screen.unmount();
    renderUi(<ProQuestionsEntry />);
    expect(screen.queryByTestId('pro-questions-entry')).toBeNull();
  });

  it('the way in says how many wait and opens the list', async () => {
    serve({ '/professionals/me/questions': page([forPro(1)]) });
    renderUi(<ProQuestionsEntry />);
    await settle();
    expect(screen.getByText('1 waiting for your answer')).toBeTruthy();
    await press(/^Questions about your photos/);
    expect(mockPush).toHaveBeenCalledWith('/pro/questions');
  });

  it('answers privately: no publish choice, and publish is never sent, while the switch is off', async () => {
    await open({
      '/professionals/me/questions': list,
      'POST /questions/': forPro(1, { status: 'answered', answer: 'Merino.' }),
    });
    expect(screen.getAllByText('Asha asked')).toHaveLength(2);
    // The held question cannot be answered, only declined.
    expect(screen.getAllByLabelText('Answer')).toHaveLength(1);
    await press('Answer');
    expect(screen.queryByLabelText(/Publish this answer/)).toBeNull();
    expect(screen.getByText('Only the person who asked can read your answer.')).toBeTruthy();
    fireEvent.changeText(screen.getByLabelText(/^Your answer/), 'Merino, matt.');
    await press('Send answer');
    expect(calls('POST', `/questions/${id(1)}/answer`)[0]![1]!.body).toEqual({
      answer: 'Merino, matt.',
      publish: false,
    });
  });

  it('offers publishing, unticked, only while the public switch is on', async () => {
    mock.on = [...mock.on, PUBLIC];
    await open({ '/professionals/me/questions': list, 'POST /questions/': forPro(1) });
    await press('Answer');
    await press(/Publish this answer/);
    fireEvent.changeText(screen.getByLabelText(/^Your answer/), 'Merino, matt.');
    await press('Send answer');
    expect(calls('POST', '/questions/')[0]![1]!.body).toEqual({
      answer: 'Merino, matt.',
      publish: true,
    });
  });

  it('declines with a reason, which must be chosen', async () => {
    await open({ '/professionals/me/questions': list, 'POST /questions/': forPro(1) });
    await press('Decline');
    await press('Decline', -1 + screen.getAllByLabelText('Decline').length);
    expect(screen.getByText('Choose a reason.')).toBeTruthy();
    expect(calls('POST', '/questions/')).toHaveLength(0);
    fireEvent.press(screen.getAllByRole('radio').at(-1)!);
    await press('Decline', -1 + screen.getAllByLabelText('Decline').length);
    expect(calls('POST', `/questions/${id(1)}/decline`)).toHaveLength(1);
  });

  it('a question settled elsewhere is said plainly and the list is read again', async () => {
    await open({
      '/professionals/me/questions': list,
      'POST /questions/': refuse('INVALID_STATE', 409),
    });
    await press('Answer');
    fireEvent.changeText(screen.getByLabelText(/^Your answer/), 'Merino, matt.');
    const before = calls('GET', '/professionals/me/questions').length;
    await press('Send answer');
    expect(screen.getByText(/already closed/)).toBeTruthy();
    expect(calls('GET', '/professionals/me/questions').length).toBe(before + 1);
  });

  it('a suspended professional can read but not answer', async () => {
    mock.me = { ...proMe, status: 'suspended' };
    await open({ '/professionals/me/questions': list });
    expect(screen.getByText(/Questions are read only/)).toBeTruthy();
    expect(screen.getByLabelText('Answer').props.accessibilityState).toMatchObject({
      disabled: true,
    });
  });
});

describe('a tapped notice opens its list', () => {
  const tap = (code: string, activeRole: 'homeowner' | 'professional') => {
    const plan = planTap(
      { v: 1, n: id(1), code, link: '/notifications' },
      { signedIn: true, status: 'active', activeRole, roles: ['homeowner', 'professional'] },
    );
    return 'path' in plan ? [plan.kind, plan.path] : [plan.kind];
  };

  it('while the lists exist', () => {
    mock.on = [FOLLOWS, QUESTIONS, 'smc_nav_v3'];
    expect(tap('NTF-25', 'professional')).toEqual(['open', '/pro/questions']);
    expect(tap('NTF-25', 'homeowner')).toEqual(['switch_role', '/pro/questions']);
    expect(tap('NTF-29', 'homeowner')).toEqual(['open', '/community?segment=questions']);
    expect(tap('NTF-44', 'homeowner')).toEqual(['open', '/community?segment=following']);
  });

  it('and the notification centre otherwise, as today', () => {
    mock.on = [FOLLOWS];
    for (const code of ['NTF-25', 'NTF-29', 'NTF-44'])
      expect(tap(code, 'professional').at(-1)).toBe('/notifications');
  });
});

describe('INT-03 AC-7: the portfolio photo', () => {
  const openViewer = async (on: string[]) => {
    mock.on = on;
    await openStory();
    await press(PROJECT.photoAlt(1, 2, 'Home 1'));
    expect(screen.getByRole('button', { name: 'Next photo' })).toBeTruthy();
  };

  it('has no way to ask with the look switch off', async () => {
    await openViewer([]);
    expect(screen.queryByRole('button', { name: ASK_PHOTO })).toBeNull();
  });
  it('has it with the switch on', async () => {
    await openViewer(['mvx_look_search']);
    expect(screen.getByRole('button', { name: ASK_PHOTO })).toBeTruthy();
  });
});
