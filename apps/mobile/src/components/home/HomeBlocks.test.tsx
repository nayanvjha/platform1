import { fireEvent, render, screen } from '@testing-library/react-native';
import type { MeHome, MeHomeJob, MeHomeWaitingItem } from '@tatva/contracts';
import { activeWhen, editedAgo, lastLoaded, waitingLine } from '@/lib/me-home';
import { inr } from '@/lib/project-record';
import { resetLocale, setLocaleOverride } from '@/lib/i18n';
import { HOME_BLOCKS_COPY, HomeBlocks, waitingHref, waitingSub, waitingTitle } from './HomeBlocks';

/**
 * R-05-home (design parity 015 homeowner, 017 offline): the Home blocks drawn from `GET /me/home`.
 * The data is fixed here; the server's own rules (who may see a project name, how waiting is
 * counted) are tested in the API's `me-home` tests.
 */

const mockPush = jest.fn<void, unknown[]>();
jest.mock('expo-router', () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }));
jest.mock('@/lib/session/store', () => ({
  sessionStore: { get: () => Promise.resolve('token') },
}));

// A fixed clock (midday IST, 14 Dec 2026), so "yesterday" and "last month" never drift.
jest.useFakeTimers({
  now: new Date('2026-12-14T06:30:00Z'),
  doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
});
afterAll(() => jest.useRealTimers());
const NOW = Date.now();
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const H = 3_600_000;
const D = 24 * H;
const P1 = '11111111-1111-4111-8111-111111111111';
const P2 = '22222222-2222-4222-8222-222222222222';
const J1 = '33333333-3333-4333-8333-333333333333';
const PLAN = '44444444-4444-4444-8444-444444444444';
const BOARD = '55555555-5555-4555-8555-555555555555';

const estimate: MeHomeWaitingItem = {
  kind: 'review_estimate',
  id: `${J1}:review_estimate`,
  subject_id: J1,
  count: 1,
  actor_first_name: 'Meera',
  job_title: 'Kitchen',
  home_project: { id: P1, name: 'Rao residence' },
  amount_paise: 124_000_000,
  created_at: ago(H),
};

function home(over: Partial<MeHome> = {}): MeHome {
  return {
    face: 'homeowner',
    order: ['continue', 'projects', 'waiting', 'saved'],
    continue: {
      status: 'ok',
      items: [
        {
          kind: 'plan',
          id: PLAN,
          title: 'Kitchen plan',
          updated_at: ago(2 * H),
          home_project: { id: P1, name: 'Rao residence' },
          image: null,
        },
        {
          kind: 'board',
          id: BOARD,
          title: 'Living room board',
          updated_at: ago(D + H),
          home_project: null,
          image: {
            file_id: BOARD,
            url: 'https://img.test/board.jpg',
            width: 800,
            height: 600,
            alt: 'Living room board',
          },
        },
      ],
    },
    projects: {
      status: 'ok',
      total: 2,
      items: [
        {
          id: P1,
          name: 'Rao residence',
          role: 'owner',
          has_cover: false,
          asset_count: 3,
          last_activity_at: ago(H),
          waiting_count: 2,
        },
        {
          id: P2,
          name: 'Kasauli cottage',
          role: 'owner',
          has_cover: false,
          asset_count: 0,
          last_activity_at: ago(40 * D),
          waiting_count: 0,
        },
      ],
    },
    waiting: { status: 'ok', total: 3, items: [estimate] },
    jobs: { status: 'off' },
    saved: { status: 'ok', items: [] },
    ...over,
  };
}

beforeEach(() => mockPush.mockReset());

describe('015 online', () => {
  it('draws Continue, Your projects and Waiting on you in the server order', () => {
    render(<HomeBlocks home={home()} offline={false} loadedAt={null} />);
    expect(screen.getByText('Continue')).toBeTruthy();
    expect(screen.getByText('Kitchen plan')).toBeTruthy();
    expect(screen.getByText('Edited 2 hours ago')).toBeTruthy();
    expect(screen.getByText('Edited yesterday')).toBeTruthy();
    expect(screen.getByText('Your projects')).toBeTruthy();
    expect(screen.getByText('Owner, active today')).toBeTruthy();
    expect(screen.getByText('2 waiting')).toBeTruthy();
    expect(screen.getByText('Waiting on you')).toBeTruthy();
    expect(screen.getByText('3')).toBeTruthy();
    expect(screen.getByText('Estimate to review')).toBeTruthy();
    expect(screen.getByText(`Rao residence, ${inr(124_000_000)}`)).toBeTruthy();
    const ids = screen
      .getByTestId('home-blocks')
      .children.map((c) => (c as { props: { testID?: string } }).props.testID);
    expect(ids).toEqual(['home-continue', 'home-projects-block', 'home-waiting']);
  });

  it('UX-03: a Continue card never cuts its title or time to one line at large text', () => {
    render(<HomeBlocks home={home()} offline={false} loadedAt={null} />);
    expect(screen.getByText('Kitchen plan').props.numberOfLines).toBe(2);
    expect(screen.getByText('Edited 2 hours ago').props.numberOfLines).toBe(2);
  });

  it('follows a different order from the setting', () => {
    render(
      <HomeBlocks
        home={home({ order: ['waiting', 'projects', 'continue'] })}
        offline={false}
        loadedAt={null}
      />,
    );
    const ids = screen
      .getByTestId('home-blocks')
      .children.map((c) => (c as { props: { testID?: string } }).props.testID);
    expect(ids).toEqual(['home-waiting', 'home-projects-block', 'home-continue']);
  });

  it('leaves no hole for a failed or empty source', () => {
    render(
      <HomeBlocks
        home={home({
          continue: { status: 'failed' },
          waiting: { status: 'ok', total: 0, items: [] },
        })}
        offline={false}
        loadedAt={null}
      />,
    );
    expect(screen.queryByText('Continue')).toBeNull();
    expect(screen.queryByText('Waiting on you')).toBeNull();
    expect(screen.getByText('Your projects')).toBeTruthy();
  });

  it('opens the job from Review, the plan from its card, the project from its row', () => {
    render(<HomeBlocks home={home()} offline={false} loadedAt={null} />);
    fireEvent.press(screen.getByLabelText('Review: Estimate to review'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/record/[id]', params: { id: J1 } });
    fireEvent.press(screen.getByLabelText('Kitchen plan, Edited 2 hours ago'));
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/plans/[id]', params: { id: PLAN } });
    fireEvent.press(screen.getByLabelText('Kasauli cottage, Owner, active last month'));
    expect(mockPush).toHaveBeenLastCalledWith({
      pathname: '/home-projects/[id]',
      params: { id: P2 },
    });
  });
});

describe("088: a job's photo", () => {
  const job = (id: string, image?: MeHomeJob['image']): MeHomeJob => ({
    id: `00000000-0000-4000-8000-0000000088${id}`,
    title: 'TEST Kitchen',
    status: 'active',
    client_first_name: 'Priya',
    next: null,
    updated_at: ago(D),
    ...(image === undefined ? {} : { image }),
  });
  const draw = (...items: MeHomeJob[]) =>
    render(
      <HomeBlocks
        home={home({
          face: 'professional',
          order: ['jobs'],
          jobs: { status: 'ok', total: items.length, items },
        })}
        offline={false}
        loadedAt={null}
      />,
    );
  const image = { file_id: P1, url: 'https://s.test/j.jpg', width: 1, height: 1, alt: '' };

  it('shows the photo, and the icon where there is none or it does not load', () => {
    draw(job('01', image), job('02', null));
    const photo = screen.getByTestId(`job-photo-${job('01').id}`);
    expect(photo.props.source).toEqual([{ uri: image.url }]);
    expect(screen.queryByTestId(`job-photo-${job('02').id}`)).toBeNull();
    fireEvent(photo, 'error');
    expect(screen.queryByTestId(`job-photo-${job('01').id}`)).toBeNull();
    expect(screen.getAllByText('TEST Kitchen')).toHaveLength(2);
  });
});

describe('017 offline', () => {
  it('drops the pills, chevrons and Waiting on you, and says when it was loaded', () => {
    render(<HomeBlocks home={home()} offline loadedAt={ago(H)} />);
    expect(screen.queryByText('2 waiting')).toBeNull();
    expect(screen.queryByText('Waiting on you')).toBeNull();
    expect(screen.getByText('Owner, last loaded today')).toBeTruthy();
    expect(screen.getByText('Owner')).toBeTruthy();
    expect(screen.queryByText(/active/)).toBeNull();
  });

  it('says "Picture not loaded" for a picture that failed offline', () => {
    render(<HomeBlocks home={home()} offline loadedAt={ago(H)} />);
    fireEvent(screen.getByTestId(`continue-image-${BOARD}`), 'error');
    expect(screen.getByText('Picture not loaded')).toBeTruthy();
  });
});

describe('wording', () => {
  it('spells out the waiting count (015 V2)', () => {
    expect(waitingLine(0)).toBeNull();
    expect(waitingLine(1)).toBe('One thing is waiting for you.');
    expect(waitingLine(3)).toBe('Three things are waiting for you.');
    expect(waitingLine(12)).toBe('12 things are waiting for you.');
  });

  it('dates edits and activity', () => {
    const now = new Date('2026-12-14T12:00:00Z');
    expect(editedAgo('2026-12-14T10:00:00Z', now)).toBe('Edited 2 hours ago');
    expect(editedAgo('2026-12-13T10:00:00Z', now)).toBe('Edited yesterday');
    expect(editedAgo('2026-11-02T10:00:00Z', now)).toBe('Edited 2 Nov 2026');
    expect(activeWhen('2026-12-14T01:00:00Z', now)).toBe('active today');
    expect(activeWhen('2026-12-10T01:00:00Z', now)).toBe('active this week');
    expect(activeWhen('2026-11-20T01:00:00Z', now)).toBe('active last month');
    expect(lastLoaded('2026-12-13T08:00:00Z', now)).toBe('last loaded yesterday');
  });

  it('114: what each waiting row asks for is in Hindi, the amount and names as written', async () => {
    await setLocaleOverride('hi');
    try {
      expect(HOME_BLOCKS_COPY.waiting).toBe('आपके लिए रुके काम');
      expect(waitingTitle(estimate)).toBe('देखने के लिए अनुमान');
      expect(waitingSub(estimate)).toBe(`Rao residence, ${inr(124_000_000)}`);
      const kinds: MeHomeWaitingItem['kind'][] = [
        'review_estimate',
        'review_change',
        'send_estimate',
        'confirm_milestones',
        'check_snags',
        'accept_handover',
        'invite',
        'plan_review',
        'site_visit',
        'plan_approval',
      ];
      for (const kind of kinds)
        for (const count of [1, 3])
          expect(waitingTitle({ ...estimate, kind, count, actor_first_name: null })).not.toMatch(
            /[A-Za-z]/,
          );
    } finally {
      resetLocale();
    }
  });

  it('never names the project of an invitation, and opens the right screens', () => {
    const invite: MeHomeWaitingItem = {
      ...estimate,
      kind: 'invite',
      id: 'm1',
      subject_id: P1,
      home_project: null,
      job_title: null,
      amount_paise: null,
      actor_first_name: 'Priya',
    };
    expect(waitingTitle(invite)).toBe('Priya invited you to a project');
    expect(waitingSub(invite)).toBeNull();
    expect(waitingHref(invite)).toBe('/home-projects');
    expect(waitingHref({ ...estimate, kind: 'check_snags' })).toEqual({
      pathname: '/record/[id]/issues',
      params: { id: J1 },
    });
    const handover: MeHomeWaitingItem = { ...estimate, kind: 'accept_handover' };
    expect(waitingTitle(handover)).toBe('Handover to accept');
    expect(waitingHref(handover)).toEqual({
      pathname: '/record/[id]/handover',
      params: { id: J1 },
    });
  });
});
