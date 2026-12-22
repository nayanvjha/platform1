import type * as ReactModule from 'react';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ProjectActivityItem } from '@tatva/contracts';
import type * as ApiModule from '@/lib/api';
import type * as ClientModule from '@/lib/api/client';
import { dayLabel } from '@/lib/dates';
import { emitConnection } from '@/lib/testing/fixtures';
import { activityText } from './activity-copy';
import { ActivityScreen } from './ActivityScreen';
import { PID, project } from './fixtures';
import { flush, isDisabled, wrap } from './testing';

/**
 * Design parity P2.4 (screens 026, 028): the job's Activity feed over `GET /projects/{id}/activity`.
 * The screen calls the real API client (`createApiClient`, contract check and error envelope); only
 * `fetch` is replaced, and it routes to `mockRequest` by path.
 */

type Opts = { method?: string };
const mockRequest = jest.fn<Promise<unknown>, [string, Opts?]>();
const mockFetchMode = { offline: false };
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  const client = jest.requireActual<typeof ClientModule>('@/lib/api/client');
  const reply = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const fetchImpl = async (url: string, init?: RequestInit) => {
    if (mockFetchMode.offline) throw new TypeError('Network request failed');
    const path = url.replace('http://api.test/api/v1', '');
    try {
      return reply(200, await mockRequest(path, { method: init?.method ?? 'GET' }));
    } catch (e) {
      const err = e as { status?: number; code?: string };
      const status = err.status ?? 500;
      const code = err.code ?? 'INTERNAL_ERROR';
      return reply(status, { error: { code, message: code, details: {}, request_id: 'r' } });
    }
  };
  return {
    ...actual,
    api: client.createApiClient({
      baseUrl: 'http://api.test/api/v1',
      getToken: () => Promise.resolve('tok'),
      appVersion: '1.0.0',
      platform: 'ios',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    }),
  };
});

jest.mock('expo-router', () => ({
  useFocusEffect: (cb: () => void | (() => void)) =>
    jest.requireActual<typeof ReactModule>('react').useEffect(cb, [cb]),
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
}));

const mockFiles = new Map<string, string>();
jest.mock('expo-file-system', () => ({
  Paths: { cache: {} },
  File: class {
    name: string;
    constructor(_d: unknown, name: string) {
      this.name = name;
    }
    get exists() {
      return mockFiles.has(this.name);
    }
    create() {
      mockFiles.set(this.name, '');
    }
    write(s: string) {
      mockFiles.set(this.name, s);
    }
    text() {
      return Promise.resolve(mockFiles.get(this.name) ?? '');
    }
    delete() {
      mockFiles.delete(this.name);
    }
  },
}));

let mockWords = false;
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<Record<string, unknown>>('@/lib/features'),
  useFeatures: () => (mockWords ? { mvx_project_words: { state: 'on', missing: [] } } : {}),
}));

const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ANKIT = { side: 'professional' as const, display_name: 'Ankit Mehra', is_me: false };
const ME = { side: 'homeowner' as const, display_name: 'Ananya Rao', is_me: true };

function item(n: number, over: Partial<ProjectActivityItem>): ProjectActivityItem {
  return {
    id: uid(n),
    kind: 'project_updated',
    group: 'project',
    actor: ANKIT,
    version: null,
    fields: [],
    milestone: null,
    issue: null,
    from: null,
    to: null,
    from_date: null,
    to_date: null,
    cancel_code: null,
    created_at: '2026-12-12T08:35:00.000Z',
    ...over,
  };
}

const ACCEPTED = item(1, {
  kind: 'estimate_accepted',
  group: 'estimate',
  actor: ME,
  version: 2,
  created_at: '2026-12-12T08:35:00.000Z',
});
const SNAG = item(2, {
  kind: 'issue_raised',
  group: 'issue',
  actor: ME,
  issue: { id: uid(90), title: 'Hinge loose' },
  created_at: '2026-12-12T04:18:00.000Z',
});
const SENT = item(3, {
  kind: 'estimate_sent',
  group: 'estimate',
  version: 2,
  created_at: '2026-12-10T06:00:00.000Z',
});
const CREATED = item(4, { fields: ['created'], created_at: '2026-12-09T06:00:00.000Z' });

const BASE = `/projects/${PID}/activity`;
let pages: Record<string, { data: ProjectActivityItem[]; next_cursor: string | null }>;

beforeEach(() => {
  jest.clearAllMocks();
  mockFiles.clear();
  mockFetchMode.offline = false;
  mockWords = false;
  emitConnection(true, true);
  pages = {
    [`${BASE}?limit=20`]: { data: [ACCEPTED, SNAG, SENT], next_cursor: 'c1' },
    [`${BASE}?limit=20&cursor=c1`]: { data: [CREATED], next_cursor: null },
  };
  mockRequest.mockImplementation((path) => {
    if (path === `/projects/${PID}`) return Promise.resolve(project({ title: 'Rao residence' }));
    const page = pages[path];
    if (page) return Promise.resolve(page);
    return Promise.reject(new Error(`unexpected ${path}`));
  });
});

const show = async () => {
  const view = wrap(<ActivityScreen id={PID} />);
  await flush();
  return view;
};
const paths = () => mockRequest.mock.calls.map(([p]) => p);

describe('P2.4 Activity feed (screen 026)', () => {
  it('UX-07: the rows and the filter say job with the words on', async () => {
    mockWords = true;
    pages[`${BASE}?limit=20`] = { data: [CREATED], next_cursor: null };
    await show();
    expect(screen.getByText('Ankit started the job')).toBeTruthy();
    expect(screen.queryByText('Ankit started the project')).toBeNull();
  });

  it('reads GET /projects/{id}/activity?limit=20 and draws real events newest first, by day', async () => {
    await show();
    expect(paths().filter((p) => p === `${BASE}?limit=20`)).toHaveLength(1);
    expect(paths()).toContain(`/projects/${PID}`);
    expect(screen.getByText('Rao residence')).toBeTruthy();
    const texts = [
      'You accepted the estimate, version 2',
      'You raised Hinge loose',
      'Ankit sent a new estimate, version 2',
    ];
    texts.forEach((t) => expect(screen.getByText(t)).toBeTruthy());
    const order = screen
      .getAllByTestId(/^activity-row-/)
      .map((r) => (r.props as { testID: string }).testID);
    expect(order).toEqual([ACCEPTED, SNAG, SENT].map((i) => `activity-row-${i.id}`));
    expect(screen.getByText(dayLabel(ACCEPTED.created_at).toUpperCase())).toBeTruthy();
    expect(screen.getByText(dayLabel(SENT.created_at).toUpperCase())).toBeTruthy();
    expect(screen.queryByTestId('activity-stale')).toBeNull();
  });

  it('Show more sends the signed cursor, appends the next page and goes when there is no more', async () => {
    await show();
    fireEvent.press(screen.getByTestId('activity-more'));
    await flush();
    expect(paths()).toContain(`${BASE}?limit=20&cursor=c1`);
    expect(screen.getByText('Ankit started the project')).toBeTruthy();
    expect(screen.getAllByTestId(/^activity-row-/)).toHaveLength(4);
    expect(screen.queryByTestId('activity-more')).toBeNull();
  });

  it('a filter narrows what has loaded to one area', async () => {
    await show();
    fireEvent.press(screen.getByText('Snags'));
    expect(screen.getByText('You raised Hinge loose')).toBeTruthy();
    expect(screen.queryByText('You accepted the estimate, version 2')).toBeNull();
    expect(screen.queryByText('Comments')).toBeNull();
    expect(screen.queryByText('People')).toBeNull();
  });

  it('a job the reader cannot see (404) is not available', async () => {
    mockRequest.mockImplementation(() =>
      Promise.reject(Object.assign(new Error('NOT_FOUND'), { status: 404, code: 'NOT_FOUND' })),
    );
    await show();
    expect(screen.getByText('This activity is not available')).toBeTruthy();
  });
});

describe('P2.4 Activity offline (screen 028)', () => {
  it('offline shows the last loaded page with "Last updated {time}" and no Show more', async () => {
    const first = await show();
    expect(mockFiles.size).toBe(1);
    first.unmount();
    mockFetchMode.offline = true;
    await show();
    act(() => {
      emitConnection(false, false);
    });
    await flush();
    await waitFor(() => expect(screen.getByTestId('activity-stale')).toBeTruthy());
    expect(screen.getByText(/^Last updated \d{1,2}:\d{2} (am|pm)$/)).toBeTruthy();
    expect(screen.getByText('You accepted the estimate, version 2')).toBeTruthy();
    expect(isDisabled(screen.getByTestId('activity-more'))).toBe(true);
  });

  it('a failed read while online shows the copy with "Couldn\'t refresh." and Try again reads again', async () => {
    const first = await show();
    first.unmount();
    mockFetchMode.offline = true;
    await show();
    expect(screen.getByText("Couldn't refresh.")).toBeTruthy();
    mockFetchMode.offline = false;
    fireEvent.press(screen.getByTestId('activity-retry'));
    await flush();
    expect(screen.queryByTestId('activity-stale')).toBeNull();
    expect(isDisabled(screen.getByTestId('activity-more'))).toBe(false);
  });

  it('offline with nothing saved: "Nothing has loaded yet" and the way back', async () => {
    mockFetchMode.offline = true;
    act(() => {
      emitConnection(false, false);
    });
    await show();
    expect(screen.getByTestId('activity-offline-empty')).toBeTruthy();
    expect(screen.getByText('Nothing has loaded yet.')).toBeTruthy();
    expect(screen.getByText('Back to the project')).toBeTruthy();
  });
});

describe('P2.4 row wording', () => {
  it('names the actor, falls back for the system and missing titles, and never prints raw status', () => {
    expect(activityText(item(5, { kind: 'project_cancelled', actor: null }))).toBe(
      'The project was cancelled',
    );
    expect(
      activityText(item(6, { kind: 'issue_fixed', actor: null, from: 'open', to: 'fixed' })),
    ).toBe('Someone marked a snag as fixed');
    expect(activityText(item(7, { fields: ['design'], version: 3 }))).toBe(
      'Ankit linked a design, version 3',
    );
    expect(activityText(item(11, { fields: ['design'], version: null }))).toBe(
      'Ankit removed the linked design',
    );
    expect(activityText(item(8, { fields: ['estimate_filled_from_plan'] }))).toBe(
      'Ankit filled the draft estimate from the plan',
    );
    expect(activityText(item(9, { fields: ['title', 'board'] }))).toBe(
      'Ankit renamed the project and changed its board',
    );
    expect(
      activityText(
        item(10, {
          kind: 'milestone_date_moved',
          milestone: { id: uid(91), title: 'Carcass fitted' },
          from_date: '2026-12-14',
          to_date: '2026-12-18',
        }),
      ),
    ).toBe('Ankit moved Carcass fitted from 14 Dec to 18 Dec');
  });
});

describe('UX-07: activity lines for a job', () => {
  it('says job only when asked, and leaves typed titles alone', () => {
    const gone = item(20, { kind: 'project_cancelled', actor: null });
    expect(activityText(gone, true)).toBe('The job was cancelled');
    expect(activityText(gone)).toBe('The project was cancelled');
    expect(activityText(item(21, { kind: 'project_closed' }), true)).toMatch(/closed the job$/);
    expect(activityText(item(22, { fields: ['title'] }), true)).toMatch(/renamed the job$/);
    expect(activityText(item(23, { fields: ['board'] }), true)).toMatch(/changed the job board$/);
  });
});
