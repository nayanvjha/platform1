import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ApprovalInbox, ApprovalInboxHistoryItem, ApprovalInboxItem } from '@tatva/contracts';
import type * as React from 'react';
import { StyleSheet } from 'react-native';
import type * as Zod from 'zod';
import type * as ApiModule from '@/lib/api';
import type * as ClientModule from '@/lib/api/client';
import { approvalsInboxCacheKey, loadApprovalsInbox } from '@/lib/approvals-inbox';
import { cacheFileName } from '@/lib/offline-cache';
import { baseMe, emitConnection } from '@/lib/testing/fixtures';
import { color } from '@/theme';
import { historyTitle } from './approvals-copy';
import { ApprovalsInboxScreen, historyHref } from './ApprovalsInboxScreen';
import { flush, wrap } from './testing';

/**
 * Design parity P2.17 (screen 073): the approvals inbox over `GET /me/approvals`. The screen calls
 * the real API client (`createApiClient`, contract check and error envelope); only `fetch` is
 * replaced, and it routes to `mockRequest` by path.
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

const mockPush = jest.fn<void, unknown[]>();
/** The screen's latest focus callback, so a test can bring the screen back into focus. */
const mockFocus: { current: (() => void) | null } = { current: null };
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof React>('react');
  return {
    router: {
      push: (...a: unknown[]) => mockPush(...a),
      replace: jest.fn(),
      back: jest.fn(),
      canGoBack: () => true,
    },
    useFocusEffect: (cb: () => void) => {
      mockFocus.current = cb;
      useEffect(() => cb(), [cb]);
    },
  };
});

jest.mock('@/lib/auth', () => {
  const { z } = jest.requireActual<typeof Zod>('zod');
  const { baseMe: me } = jest.requireActual<{ baseMe: unknown }>('@/lib/testing/fixtures');
  return {
    useAuth: () => ({ state: { kind: 'signed_in', me }, setMe: jest.fn() }),
    NoContent: z.undefined(),
  };
});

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

const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const JOB = uid(1);
const MID = uid(2);

const ESTIMATE: ApprovalInboxItem = {
  kind: 'estimate',
  job_id: JOB,
  job_title: 'Kitchen and living room',
  counterpart_name: 'Meera Nair',
  version: 3,
  change: false,
  total_paise: 48_500_000,
  milestone_id: null,
  milestone_title: null,
  at: '2026-12-14T06:00:00.000Z',
};
const MILESTONE: ApprovalInboxItem = {
  ...ESTIMATE,
  kind: 'milestone',
  version: 2,
  total_paise: null,
  milestone_id: MID,
  milestone_title: 'Carcass installed',
  at: '2026-12-13T06:00:00.000Z',
};
const ACCEPTED: ApprovalInboxHistoryItem = {
  id: uid(10),
  subject_kind: 'estimate',
  subject_id: JOB,
  subject_version: 2,
  scope: 'commercial',
  decision: 'approved',
  approver_name: 'Ananya Rao',
  approver_role: 'homeowner',
  decided_at: '2026-12-02T06:00:00.000Z',
  title: null,
  place: 'Kitchen and living room',
  job_id: JOB,
  milestone_id: null,
};
const PLAN_APPROVED: ApprovalInboxHistoryItem = {
  ...ACCEPTED,
  id: uid(11),
  subject_kind: 'plan_version',
  subject_id: uid(12),
  subject_version: 7,
  scope: 'design',
  title: 'Rao residence ground floor',
  place: 'Rao residence',
  job_id: null,
};

let inbox: ApprovalInbox;

beforeEach(() => {
  jest.clearAllMocks();
  mockFiles.clear();
  mockFetchMode.offline = false;
  emitConnection(true, true);
  inbox = {
    side: 'homeowner',
    waiting: [ESTIMATE, MILESTONE],
    open: [],
    history: [ACCEPTED, PLAN_APPROVED],
  };
  mockRequest.mockImplementation((path) =>
    path === '/me/approvals'
      ? Promise.resolve(inbox)
      : Promise.reject(new Error(`unexpected ${path}`)),
  );
});

const show = async () => {
  const view = wrap(<ApprovalsInboxScreen />);
  await flush();
  return view;
};
const paths = () => mockRequest.mock.calls.map(([p]) => p);

describe('P2.17 approvals inbox (screen 073)', () => {
  it('reads GET /me/approvals once and draws what waits, with the money line', async () => {
    await show();
    expect(paths()).toEqual(['/me/approvals']);
    expect(screen.getByText('Across all your projects, as homeowner')).toBeTruthy();
    expect(screen.getByTestId('approvals-money')).toBeTruthy();
    expect(screen.getByTestId('approvals-waiting')).toBeTruthy();
    expect(screen.getAllByText('Waiting for you')).toHaveLength(3);
    expect(screen.getByText('Quote for Kitchen and living room, version 3')).toBeTruthy();
    expect(screen.getByText('Meera Nair, sent 14 Dec')).toBeTruthy();
    expect(screen.getByText('Quote total Rs 4,85,000')).toBeTruthy();
    expect(screen.getByText('Carcass installed, Kitchen and living room')).toBeTruthy();
    expect(screen.getByText('Meera Nair asks you to confirm, 13 Dec')).toBeTruthy();
    // The homeowner has no open requests of their own: the section is not drawn.
    expect(screen.queryByTestId('approvals-open')).toBeNull();
    expect(screen.queryByText(/sign-off/i)).toBeNull();
  });

  it('Review opens the quote and Open opens the milestone on the job', async () => {
    await show();
    fireEvent.press(screen.getByLabelText('Review: Quote for Kitchen and living room, version 3'));
    expect(mockPush).toHaveBeenCalledWith(`/record/${JOB}/estimate/3`);
    fireEvent.press(screen.getByLabelText('Open: Carcass installed, Kitchen and living room'));
    expect(mockPush).toHaveBeenCalledWith(`/record/${JOB}/milestones/${MID}`);
  });

  it('only the first thing to review is filled, so the page has one lead action', async () => {
    const second: ApprovalInboxItem = { ...ESTIMATE, job_id: uid(9), version: 4 };
    inbox = { side: 'homeowner', waiting: [MILESTONE, ESTIMATE, second], open: [], history: [] };
    await show();
    const bg = (label: string | RegExp) =>
      (
        StyleSheet.flatten(screen.getByLabelText(label).props.style as object) as {
          backgroundColor?: string;
        }
      ).backgroundColor;
    expect(bg(/^Review: .*version 3$/)).toBe(color.actionPrimary);
    expect(bg(/^Review: .*version 4$/)).not.toBe(color.actionPrimary);
    expect(bg(/^Open: /)).not.toBe(color.actionPrimary);
  });

  it('a handover ready to accept is listed and opens the job handover', async () => {
    const handover: ApprovalInboxItem = {
      ...ESTIMATE,
      kind: 'handover',
      total_paise: null,
      at: '2026-12-15T06:00:00.000Z',
    };
    inbox = { side: 'homeowner', waiting: [handover], open: [], history: [] };
    await show();
    expect(screen.getByText('Handover of Kitchen and living room')).toBeTruthy();
    expect(screen.getByText('Meera Nair asks you to accept, 15 Dec')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Review: Handover of Kitchen and living room'));
    expect(mockPush).toHaveBeenCalledWith(`/record/${JOB}/handover`);
  });

  it('the history says who decided what and when; only a job row opens', async () => {
    await show();
    expect(screen.getByText('Quote version 2')).toBeTruthy();
    expect(screen.getByText('Accepted by Ananya Rao, homeowner, 2 Dec')).toBeTruthy();
    expect(screen.getByText('Plan Rao residence ground floor, version 7')).toBeTruthy();
    fireEvent.press(screen.getByTestId(`approvals-history-${ACCEPTED.id}`));
    expect(mockPush).toHaveBeenCalledWith(`/record/${JOB}/estimate/2`);
    expect(historyHref(PLAN_APPROVED)).toBeNull();
  });

  it('the professional sees open requests waiting on the client', async () => {
    inbox = { side: 'professional', waiting: [], open: [ESTIMATE], history: [] };
    await show();
    expect(screen.getByText('Across all your jobs, as professional')).toBeTruthy();
    expect(screen.getByText('Open requests')).toBeTruthy();
    expect(screen.getByText('Waiting for Meera')).toBeTruthy();
    expect(screen.getByText('Sent to Meera Nair 14 Dec')).toBeTruthy();
    expect(screen.queryByText('Review')).toBeNull();
    expect(screen.queryByTestId('approvals-waiting')).toBeNull();
  });

  it('back from the job after accepting: the inbox reads again and the item leaves', async () => {
    await show();
    expect(paths()).toHaveLength(1);
    inbox = { ...inbox, waiting: [MILESTONE] };
    act(() => {
      mockFocus.current?.();
    });
    await flush();
    expect(paths()).toEqual(['/me/approvals', '/me/approvals']);
    expect(screen.queryByText('Quote for Kitchen and living room, version 3')).toBeNull();
    expect(screen.getByText('Carcass installed, Kitchen and living room')).toBeTruthy();
  });

  it('a switched-off source leaves its section out', async () => {
    inbox = { side: 'homeowner', waiting: null, open: null, history: [ACCEPTED] };
    await show();
    expect(screen.queryByTestId('approvals-waiting')).toBeNull();
    expect(screen.getByTestId('approvals-history')).toBeTruthy();
    expect(screen.queryByTestId('approvals-money')).toBeNull();
  });

  it('nothing at all: a real empty state', async () => {
    inbox = { side: 'homeowner', waiting: [], open: [], history: [] };
    await show();
    expect(screen.getByTestId('approvals-empty')).toBeTruthy();
    expect(screen.getByText('Nothing to approve')).toBeTruthy();
  });

  it('both sources off (404) says approvals are not available', async () => {
    mockRequest.mockImplementation(() =>
      Promise.reject(Object.assign(new Error('NOT_FOUND'), { status: 404, code: 'NOT_FOUND' })),
    );
    await show();
    expect(screen.getByText('Approvals are not available yet')).toBeTruthy();
  });

  it('a server error offers Try again, which reads again', async () => {
    mockRequest.mockImplementationOnce(() => Promise.reject(new Error('boom')));
    await show();
    expect(screen.getByText('Approvals could not load')).toBeTruthy();
    fireEvent.press(screen.getByText('Try again'));
    await flush();
    expect(screen.getByTestId('approvals-waiting')).toBeTruthy();
  });
});

describe('P2.17 approvals inbox offline', () => {
  it('offline shows the last saved copy, per person, with "Last updated {time}"', async () => {
    const first = await show();
    expect([...mockFiles.keys()]).toEqual([
      cacheFileName(approvalsInboxCacheKey(baseMe.id, baseMe.active_role)),
    ]);
    first.unmount();
    mockFetchMode.offline = true;
    await show();
    act(() => {
      emitConnection(false, false);
    });
    await flush();
    await waitFor(() => expect(screen.getByTestId('approvals-stale')).toBeTruthy());
    expect(screen.getByText(/^Last updated \d{1,2}:\d{2} (am|pm)$/)).toBeTruthy();
    expect(screen.getByText('Quote for Kitchen and living room, version 3')).toBeTruthy();
  });

  it("offline never shows the list of the person's other side", async () => {
    const other = baseMe.active_role === 'professional' ? 'homeowner' : 'professional';
    await loadApprovalsInbox(baseMe.id, other);
    mockFetchMode.offline = true;
    act(() => {
      emitConnection(false, false);
    });
    await show();
    expect(screen.getByTestId('approvals-offline-empty')).toBeTruthy();
  });

  it('offline with nothing saved: "Nothing has loaded yet"', async () => {
    mockFetchMode.offline = true;
    act(() => {
      emitConnection(false, false);
    });
    await show();
    expect(screen.getByTestId('approvals-offline-empty')).toBeTruthy();
    expect(screen.getByText('Nothing has loaded yet')).toBeTruthy();
  });
});

describe('P2.17 history wording', () => {
  it('names every subject kind without a raw value', () => {
    const kinds: ApprovalInboxHistoryItem['subject_kind'][] = [
      'estimate',
      'plan_quote',
      'execution',
      'redesign',
      'plan_version',
      'design_version',
      'drawing_issue',
      'sample',
      'milestone',
      'handover',
    ];
    for (const subject_kind of kinds) {
      const t = historyTitle({ ...ACCEPTED, subject_kind, title: null });
      expect(t).not.toMatch(/_|undefined|null/);
      expect(t.length).toBeGreaterThan(0);
    }
  });
});
