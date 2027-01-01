import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, type ViewStyle } from 'react-native';
import type React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { PipelineScreen } from '@/components/pro/PipelineScreen';
import { PipelineToday } from '@/components/pro/PipelineToday';
import { ToastProvider } from '@/components/Overlays';
import type * as ApiModule from '@/lib/api';
import { dropCache, readCache, setCacheScope } from '@/lib/offline-cache';
import { replyWords } from '@/lib/pro-pipeline';
import { z } from 'zod';

// HZ-10 phone: stages, Reply due, hand moves, private note, metrics hidden below the sample.
type RequestOpts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, RequestOpts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...actual, api: { request: (p: string, o?: RequestOpts) => mockRequest(p, o) } };
});
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  useFocusEffect: (cb: () => void) => jest.requireActual<typeof React>('react').useEffect(cb, []),
  useNavigation: () => ({ addListener: () => () => undefined, dispatch: jest.fn() }),
}));
let mockOn = true;
let mockChecklist = false;
let mockStatus = 'active';
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ state: { kind: 'signed_in', me: { status: mockStatus, suspension: null } } }),
}));
let mockOffline = false;
jest.mock('@/components/States', () => ({
  ...jest.requireActual<object>('@/components/States'),
  useOffline: () => mockOffline,
}));
jest.mock('@/lib/features', () => ({
  useFeatures: () => ({}),
  featureOn: (_f: unknown, id: string) =>
    (mockOn && id === 'mvx_pro_pipeline') || (mockChecklist && id === 'mvx_pro_completeness'),
}));

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const lead = (n: number, over: Record<string, unknown> = {}) => ({
  conversation_id: id(n),
  stage: 'new',
  manual: false,
  stage_changed_at: null,
  homeowner_first_name: `Client${n}`,
  created_at: '2026-12-10T00:00:00.000Z',
  last_message_at: null,
  reply_due: false,
  request: null,
  note: null,
  waiting_since: null,
  lost_reason: null,
  project_id: null,
  consultation: null,
  ...over,
});
const counts = {
  new: 1,
  contacted: 0,
  site_visit: 0,
  quote_sent: 0,
  negotiating: 0,
  won: 0,
  lost: 0,
};
const metrics = {
  median_first_reply_s: null,
  reply_sample: 3,
  reply_window_days: 90,
  reply_rate_percent: null,
  reply_rate_sample: 2,
  rate_window_days: 30,
  requests_received_30d: 3,
  jobs_won_90d: 0,
  min_sample: 10,
  note: 'These numbers help clients choose. You can change them by replying sooner.',
};
const serve = (leads: unknown[]) =>
  mockRequest.mockImplementation((path: string) =>
    Promise.resolve(
      path.endsWith('/metrics')
        ? metrics
        : {
            counts,
            leads,
            reply_due: leads.filter((l) => (l as { reply_due: boolean }).reply_due).length,
            review_requests_due: 1,
          },
    ),
  );
const frame = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const show = async () => {
  render(
    <SafeAreaProvider initialMetrics={frame}>
      <ToastProvider>
        <PipelineScreen />
      </ToastProvider>
    </SafeAreaProvider>,
  );
  await act(async () => {
    await Promise.resolve();
  });
};
const press = async (name: string | RegExp) => {
  await act(async () => {
    fireEvent.press(screen.getAllByRole('button', { name })[0]!);
    await Promise.resolve();
  });
};

beforeEach(() => {
  mockRequest.mockReset();
  mockOn = true;
  mockStatus = 'active';
  mockOffline = false;
});

describe('the consultation card on a lead (HZ-10 section 6)', () => {
  const asked = lead(1, { request: { room_type: 'kitchen', mode: 'video_call' } });
  const request = {
    id: id(50),
    conversation_id: id(1),
    room_type: 'kitchen',
    area_sqft: 120,
    budget_band: '5_to_15l',
    timeline: '1_to_3_months',
    locality_id: null,
    pincode: null,
    mode: 'video_call',
    windows: [
      { date: '2030-01-05', part: 'morning' },
      { date: '2030-01-06', part: 'evening' },
    ],
    message: 'Please call after six.',
    status: 'requested',
    accepted_window: null,
    created_at: '2026-12-10T00:00:00.000Z',
    home_project_id: null,
  };
  const withRequest = (answer: () => Promise<unknown>) => {
    serve([asked]);
    const base = mockRequest.getMockImplementation()!;
    mockRequest.mockImplementation((path, o) =>
      path === `/conversations/${id(1)}/consultation` ? answer() : base(path, o),
    );
  };

  it('shows the budget, timeline, area and times the client gave, and nothing they left out', async () => {
    withRequest(() => Promise.resolve(request));
    await show();
    await press(/Client1/);
    expect(screen.getByLabelText('Area: About 120 sq ft')).toBeTruthy();
    expect(screen.getByLabelText(/^Budget: /)).toBeTruthy();
    expect(screen.getByLabelText(/^Start: /)).toBeTruthy();
    expect(screen.getByLabelText(/^Times asked for: .*Morning; .*Evening$/i)).toBeTruthy();
    expect(screen.queryByLabelText(/^Pincode/)).toBeNull();
    expect(screen.getByText('Waiting for your answer')).toBeTruthy();
  });

  it('says when it did not load, tries again, and keeps the short line', async () => {
    let fail = true;
    withRequest(() => (fail ? Promise.reject(new Error('down')) : Promise.resolve(request)));
    await show();
    await press(/Client1/);
    expect(screen.getByText('The request did not load.')).toBeTruthy();
    expect(screen.getByText('kitchen, video call')).toBeTruthy();
    fail = false;
    await press('Try again');
    expect(screen.getByLabelText('Area: About 120 sq ft')).toBeTruthy();
  });

  it('draws no card for a lead that came without a request', async () => {
    serve([lead(1)]);
    await show();
    await press(/Client1/);
    expect(screen.queryByTestId('lead-request')).toBeNull();
    expect(mockRequest.mock.calls.some(([p]) => p.endsWith('/consultation'))).toBe(false);
  });
});

describe('Leads pipeline', () => {
  it('says Reply due, hides numbers below the sample and says why', async () => {
    serve([lead(1, { reply_due: true })]);
    await show();
    expect(screen.getByText('1 lead is waiting for a reply')).toBeTruthy();
    // AC-8: every number states its window, and its sample or that there is not enough.
    expect(
      screen.getByText(
        'Typical first reply, last 90 days: Not enough requests yet (needs 10), 3 so far',
      ),
    ).toBeTruthy();
    expect(
      screen.getByText(
        'Replied within 48 hours, last 30 days: Not enough requests yet (needs 10), 2 so far',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Jobs won in the last 90 days: 0')).toBeTruthy();
    expect(screen.getByText('Requests in the last 30 days: 3')).toBeTruthy();
    expect(screen.getByText(/Reply due/)).toBeTruthy();
  });

  it('AC-8: with enough requests, every number states its window and its sample', async () => {
    mockRequest.mockImplementation((path: string) =>
      Promise.resolve(
        path.endsWith('/metrics')
          ? {
              ...metrics,
              median_first_reply_s: 7200,
              reply_sample: 12,
              reply_rate_percent: 80,
              reply_rate_sample: 15,
              requests_received_30d: 15,
              jobs_won_90d: 4,
            }
          : { counts, leads: [lead(1)], reply_due: 0, review_requests_due: 0 },
      ),
    );
    await show();
    const tiles = screen.getAllByText(/last \d+ days/);
    expect(tiles.map((t) => String(t.props.children))).toEqual([
      `Typical first reply, last 90 days: ${replyWords(7200)}, from 12 replies`,
      'Replied within 48 hours, last 30 days: 80% of 15 requests',
      'Requests in the last 30 days: 15',
      'Jobs won in the last 90 days: 4',
    ]);
  });

  it('moves a lead by hand and saves a private note', async () => {
    serve([lead(1)]);
    await show();
    await press(/Client1/);
    expect(screen.getByText('Next: reply to the client')).toBeTruthy();
    mockRequest.mockImplementation((path: string) =>
      Promise.resolve(
        path.endsWith('/metrics')
          ? metrics
          : path.endsWith('/pipeline')
            ? { counts, leads: [lead(1)], reply_due: 0, review_requests_due: 0 }
            : lead(1, { stage: 'site_visit', manual: true }),
      ),
    );
    fireEvent.press(screen.getByRole('radio', { name: 'Site visit' }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockRequest).toHaveBeenCalledWith(
      `/professionals/me/conversations/${id(1)}/stage`,
      expect.objectContaining({ method: 'PATCH', body: { stage: 'site_visit' } }),
    );
    fireEvent.changeText(screen.getByLabelText('Your private note'), 'Call after Diwali');
    await press('Save note');
    expect(mockRequest).toHaveBeenCalledWith(
      `/professionals/me/conversations/${id(1)}/note`,
      expect.objectContaining({ method: 'PUT', body: { body: 'Call after Diwali' } }),
    );
  });

  it('is not available while the switch is off, and reads nothing', async () => {
    mockOn = false;
    await show();
    expect(screen.getByText('Not available yet')).toBeTruthy();
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('shows why a lead is Lost and is read only for a suspended account', async () => {
    mockStatus = 'suspended';
    serve([lead(1, { stage: 'lost', lost_reason: 'Fully booked right now' })]);
    await show();
    expect(screen.getByText('Your account is suspended. Leads are read only.')).toBeTruthy();
    await press(/Client1/);
    expect(screen.getByText('Fully booked right now')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save note' })).toBeDisabled();
    // The list says it, and so does the sheet that covers the list.
    expect(
      screen.getAllByText('Your account is suspended. Leads are read only.', {
        includeHiddenElements: true,
      }),
    ).toHaveLength(2);
  });

  it('with no network, the open lead says why its controls are off (HZ-10 step 6)', async () => {
    serve([lead(1)]);
    await show();
    await press(/Client1/);
    const why = 'Connect to change the stage or save your note.';
    expect(screen.queryByText(why)).toBeNull();
    mockOffline = true;
    fireEvent.changeText(screen.getByLabelText('Your private note'), 'Call after Diwali');
    expect(screen.getByText(why)).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Site visit' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save note' })).toBeDisabled();
  });

  it('shows Today: replies due, the upcoming consultation and reviews to ask for', async () => {
    serve([lead(1, { reply_due: true, consultation: { date: '2026-12-30', part: 'evening' } })]);
    render(<PipelineToday />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByText('1 reply due. New 1')).toBeTruthy();
    expect(screen.getByText('Consultation with Client1')).toBeTruthy();
    expect(screen.getByText('30 Dec, evening')).toBeTruthy();
    expect(screen.getByText('1 finished job has no review request')).toBeTruthy();
  });

  it('Today names what hides the profile, apart from the "Finish your profile" list', async () => {
    mockChecklist = true;
    serve([]);
    const served = mockRequest.getMockImplementation()!;
    const need = (code: string, label: string) => ({ code, label, reason: 'r', jump_to: 'x' });
    const project = need('project_photos', 'One published project with at least 3 photos');
    const answer = (missing: object[]) =>
      mockRequest.mockImplementation((...a: Parameters<typeof served>) =>
        a[0] === '/professionals/me/completeness'
          ? Promise.resolve({ missing, visible: false, reason_if_hidden: 'Hidden', rule: 'r' })
          : served(...a),
      );
    const settle = () =>
      act(async () => {
        for (let i = 0; i < 8; i += 1) await Promise.resolve();
      });
    answer([project]);
    render(<PipelineToday />);
    await settle();
    expect(screen.getByText('Hidden from clients, 1 thing missing')).toBeTruthy();
    expect(screen.getByText('One published project with at least 3 photos')).toBeTruthy();
    expect(screen.queryByText('Finish your profile')).toBeNull();
    screen.unmount();
    answer([need('bio', 'About you'), project]);
    render(<PipelineToday />);
    await settle();
    mockChecklist = false;
    expect(screen.getByText('Hidden from clients, 2 things missing')).toBeTruthy();
    expect(screen.getByText('About you, and 1 more')).toBeTruthy();
  });

  it("Today keeps last visit's room until its answer lands, then takes its own height", async () => {
    let answer!: () => void;
    const wait = new Promise<void>((done) => (answer = done));
    serve([lead(1, {})]);
    const served = mockRequest.getMockImplementation()!;
    mockRequest.mockImplementation((...a: Parameters<typeof served>) =>
      a[0] === '/professionals/me/pipeline' ? wait.then(() => served(...a)) : served(...a),
    );
    render(<PipelineToday held={180} />);
    const room = () => StyleSheet.flatten(screen.root.props.style as ViewStyle).minHeight;
    expect(room()).toBe(180);
    await act(async () => {
      answer();
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
    });
    expect(screen.getByText('New 1', { exact: false })).toBeTruthy();
    expect(room()).toBeUndefined();
  });

  it('Today opens with the numbers of the last visit, drops them when the read fails, and keeps no names', async () => {
    const settle = () =>
      act(async () => {
        for (let i = 0; i < 12; i += 1) await Promise.resolve();
      });
    setCacheScope(id(900));
    serve([lead(1, { reply_due: true, consultation: { date: '2026-12-30', part: 'evening' } })]);
    render(<PipelineToday held={180} />);
    await settle();
    expect(screen.getByText('1 reply due. New 1')).toBeTruthy();
    screen.unmount();

    const raw = await readCache('pro-lead-counts', z.unknown());
    expect(raw?.value).toEqual({ reply_due: 1, counts: expect.anything() as unknown });
    expect(JSON.stringify(raw)).not.toContain('Client1');

    let fail!: () => void;
    mockRequest.mockImplementation(() => new Promise((_, no) => (fail = () => no(new Error('x')))));
    render(<PipelineToday held={180} />);
    await settle();
    expect(screen.getByText('1 reply due. New 1')).toBeTruthy();
    expect(screen.queryByText('Consultation with Client1')).toBeNull();
    fail();
    await settle();
    expect(screen.queryByText('1 reply due. New 1')).toBeNull();
    expect(screen.getByText(/^Your requests by stage/)).toBeTruthy();
    dropCache('pro-lead-counts');
    setCacheScope(null);
  });

  it('words a reply time without false precision', () => {
    expect(replyWords(null)).toBe('Not enough requests yet');
    expect(replyWords(5400)).toBe('About 2 hours');
    expect(replyWords(90000)).toBe('About 1 day');
  });
});
