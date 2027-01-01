import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { consultationDays } from '@tatva/contracts';
import type React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as Chip from '@/components/projects/ProjectChip';
import { ConsultationCard } from '@/components/messaging/ConsultationCard';
import { ConsultationScreen } from '@/components/messaging/ConsultationScreen';
import { DayChoice } from '@/components/messaging/DayChoice';
import { RequestConsultation } from '@/components/messaging/RequestConsultation';
import { ToastProvider } from '@/components/Overlays';
import { MONTH_NAMES } from '@/components/project-record/milestone-copy';
import { ApiError } from '@/lib/api';
import type * as ApiModule from '@/lib/api';
import type * as ConsultationModule from '@/lib/consultation';
import {
  answerProblem,
  CONSULT_ANSWER,
  CONSULT_COPY,
  consultationDrafts,
  consultationIssues,
  dayOptions,
  EMPTY_DRAFT,
  pincodeOk,
  readDraft,
  partOptions,
  todayHere,
  windowLabel,
} from '@/lib/consultation';
import { setCacheScope } from './offline-cache';
import { forgetOwnProjects, forgetProjectContext } from '@/lib/project-context';
import { isReturnPath, signInFlow } from '@/lib/sign-in-flow';

// HZ-09: the consultation request on the phone. The form says what is missing in words, sends one
// request with one key, and opens the conversation.
type RequestOpts = { method?: string; body?: unknown; idempotencyKey?: string };
const mockRequest = jest.fn<Promise<unknown>, [string, RequestOpts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return {
    ...actual,
    api: { request: (path: string, opts?: RequestOpts) => mockRequest(path, opts) },
  };
});
/** Each field's count of the presses of Send that found it missing first, in the form's order. */
const mockPresses: number[] = [];
jest.mock('@/components/RevealOn', () => ({
  RevealOn: ({ press, children }: { press: number; children: React.ReactNode }) => {
    mockPresses.push(press);
    return children;
  },
}));
const mockReplace = jest.fn<void, unknown[]>();
const mockPush = jest.fn<void, unknown[]>();
jest.mock('expo-router', () => ({
  useFocusEffect: (run: () => void | (() => void)) => {
    const { useEffect } = jest.requireActual<typeof React>('react');
    useEffect(run, [run]);
  },
  router: {
    push: (...a: unknown[]) => {
      mockPush(...a);
    },
    replace: (...a: unknown[]) => {
      mockReplace(...a);
    },
    back: jest.fn(),
    canGoBack: () => true,
  },
}));
let mockShareOn = false;
let mockContextOn = false;
const MOCK_SHARE_FLAGS = ['enquiry_project_share', 'project_spine', 'ai_redesign', 'sharing'];
jest.mock('@/lib/features', () => ({
  useFeatures: () => ({}),
  currentFeatures: () => ({}),
  featureOn: (_f: unknown, id: string) => id === 'mvx_consultation',
  featureState: (_f: unknown, id: string) =>
    (mockShareOn && MOCK_SHARE_FLAGS.includes(id)) ||
    (mockContextOn && id === 'mvx_project_context')
      ? 'on'
      : 'off',
}));
const mockHomeowner = { id: 'u1', roles: ['homeowner'], active_role: 'homeowner' };
let mockAuth: { state: { kind: string; me?: unknown } };
jest.mock('@/lib/auth', () => ({ useAuth: () => mockAuth }));
jest.mock('@/components/RoleSwitchSheet', () => ({ RoleSwitchSheet: () => null }));
// The kept answers live in files; here, in a map.
const mockFiles = new Map<string, string>();
jest.mock('expo-file-system', () => ({
  Paths: { cache: {}, document: {} },
  File: class {
    name: string;
    constructor(_dir: unknown, name: string) {
      this.name = name;
    }
    get exists() {
      return mockFiles.has(this.name);
    }
    create() {
      mockFiles.set(this.name, '');
    }
    write(t: string) {
      mockFiles.set(this.name, t);
    }
    text() {
      return Promise.resolve(mockFiles.get(this.name) ?? '');
    }
    delete() {
      mockFiles.delete(this.name);
    }
  },
}));
const MOCK_AREA = '55555555-5555-4555-8555-555555555555';
const mockProfile = {
  id: '11111111-1111-4111-8111-111111111111',
  slug: 'asha-rao',
  display_name: 'Asha Rao',
  first_reply_median_s: 3 * 3600,
};
/** The profile read, when a test needs it to have failed. */
let mockRead: { data: null; status: string; retry: () => void } | null = null;
jest.mock('@/lib/discovery', () => ({
  cacheFileName: (key: string) => `discovery-${key}.json`,
  discoveryApi: { profile: jest.fn() },
  useLocalities: () => ({ value: [{ id: MOCK_AREA, name: 'Sector 56' }], failed: false }),
  usePublicRead: () => mockRead ?? { data: mockProfile, status: 'ready', fromCache: false },
}));

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const show = async (ui: React.ReactElement) => {
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ToastProvider>{ui}</ToastProvider>
    </SafeAreaProvider>,
  );
  await act(async () => {
    await Promise.resolve();
  });
};
beforeEach(() => {
  mockRead = null;
  mockRequest.mockReset();
  mockReplace.mockReset();
  mockRequest.mockResolvedValue({ data: [] });
  mockPush.mockReset();
  mockFiles.clear();
  consultationDrafts.clear('asha-rao');
  mockShareOn = false;
  mockContextOn = false;
  forgetProjectContext('p-1');
  forgetOwnProjects();
  mockAuth = { state: { kind: 'signed_in', me: mockHomeowner } };
});

describe('consultationIssues', () => {
  const ok = { room: 'kitchen', budget: '5_to_15l', timeline: 'exploring', area: '', pincode: '' };
  it('is empty when the required answers are there', () => {
    expect(consultationIssues(ok)).toEqual([]);
  });
  it('names each missing answer and a bad pincode or area', () => {
    expect(consultationIssues({ ...ok, room: null, budget: null, timeline: null })).toHaveLength(3);
    expect(consultationIssues({ ...ok, pincode: '012345' })).toEqual([
      'A pincode is six digits and does not start with 0.',
    ]);
    expect(consultationIssues({ ...ok, area: '5' })).toEqual([
      'Area is a number from 20 to 100000.',
    ]);
    expect(pincodeOk('122011')).toBe(true);
  });
});

describe('time windows', () => {
  it('offers Today, Tomorrow and then the weekday, and labels a window in words', () => {
    const from = new Date(2026, 11, 19); // Saturday 19 Dec 2026
    const days = dayOptions(from);
    expect(days.map((d) => d.label).slice(0, 3)).toEqual(['Today', 'Tomorrow', 'Monday 21']);
    expect(days[0]!.value).toBe('2026-12-19');
    expect(windowLabel({ date: '2026-12-20', part: 'evening' }, from)).toBe('Tomorrow, evening');
  });
});

describe('ConsultationScreen', () => {
  it('shows the reply time before sending and says what is missing instead of sending', async () => {
    await show(<ConsultationScreen slug="asha-rao" projectId="p-1" />);
    expect(screen.getByTestId('consultation-reply').props.children).toBe(
      'Usually replies in 3 hours',
    );
    await act(async () => {
      fireEvent.press(screen.getByTestId('consultation-send'));
      await Promise.resolve();
    });
    expect(screen.getByText('Choose a room.')).toBeTruthy();
    expect(screen.getByText('Choose a budget range.')).toBeTruthy();
    // The page goes to the first of them, and again on the next press.
    expect(mockPresses.slice(-5)).toEqual([1, 0, 0, 0, 0]);
    await act(async () => {
      fireEvent.press(screen.getByTestId('consultation-send'));
      await Promise.resolve();
    });
    expect(mockPresses.slice(-5)).toEqual([2, 0, 0, 0, 0]);
    expect(mockRequest.mock.calls.some(([path]) => path === '/conversations/consultation')).toBe(
      false,
    );
  });
});

it('says that nobody will answer a sample professional', async () => {
  mockRead = {
    data: { ...mockProfile, is_sample: true },
    status: 'ready',
    retry: () => undefined,
  } as unknown as typeof mockRead;
  await show(<ConsultationScreen slug="asha-rao" projectId="p-1" />);
  expect(screen.getByText(/sample profile.*Nobody will answer/)).toBeTruthy();
  expect(screen.queryByText(/No reply time yet/)).toBeNull();
});

const FILLED = {
  ...EMPTY_DRAFT,
  room: 'kitchen',
  budget: '5_to_15l',
  timeline: 'exploring',
  message: 'An L-shaped kitchen.',
};
const press = async (testID: string) => {
  await act(async () => {
    fireEvent.press(screen.getByTestId(testID));
    await Promise.resolve();
  });
};
const sent = () => mockRequest.mock.calls.filter(([p]) => p === '/conversations/consultation');

describe('a link to someone who is not there', () => {
  it('says so with a way on, and offers nothing to send', async () => {
    mockRead = { data: null, status: 'not_found', retry: jest.fn() };
    await show(<ConsultationScreen slug="nobody-here" />);
    expect(screen.getByText('This professional is no longer available')).toBeTruthy();
    expect(screen.queryByTestId('consultation-send')).toBeNull();
    fireEvent.press(screen.getByText('Back to professionals'));
    expect(mockReplace).toHaveBeenCalled();
  });

  it('offers Try again when the profile could not be read', async () => {
    const retry = jest.fn();
    mockRead = { data: null, status: 'failed', retry };
    await show(<ConsultationScreen slug="asha-rao" />);
    expect(screen.getByText("We couldn't load this profile")).toBeTruthy();
    expect(screen.queryByTestId('consultation-send')).toBeNull();
    fireEvent.press(screen.getByText('Try again'));
    expect(retry).toHaveBeenCalled();
  });
});

describe('kept answers', () => {
  it('brings back known answers only, without a day that has gone by', () => {
    const future = dayOptions()[3]!.value;
    const d = readDraft(
      JSON.stringify({
        ...FILLED,
        budget: 'rich',
        windows: [
          { date: '2020-01-01', part: 'morning' },
          { date: future, part: 'evening' },
        ],
      }),
    );
    expect(d).toMatchObject({ room: 'kitchen', budget: null });
    expect(d!.windows).toEqual([{ date: future, part: 'evening' }]);
    expect(readDraft('not json')).toBeNull();
  });

  it('shows the answers again after the screen is closed, and clears them once sent', async () => {
    consultationDrafts.write('asha-rao', FILLED);
    await show(<ConsultationScreen slug="asha-rao" />);
    expect(screen.getByDisplayValue('An L-shaped kitchen.')).toBeTruthy();
    mockRequest.mockResolvedValue({ conversation: { id: 'c1' } });
    await press('consultation-send');
    expect(sent()).toHaveLength(1);
    expect(mockFiles.size).toBe(0);
  });

  // AC-7: an app kill loses everything in memory; only the file on the phone is left.
  it.each([1, 2, 3])('try %i: the draft survives an app kill', async (n) => {
    const slug = `asha-kill-${n}`;
    consultationDrafts.write(slug, { ...FILLED, message: `Kitchen ${n}` });
    let fresh: typeof consultationDrafts | undefined;
    jest.isolateModules(() => {
      fresh =
        jest.requireActual<typeof ConsultationModule>('@/lib/consultation').consultationDrafts;
    });
    expect(fresh).not.toBe(consultationDrafts);
    expect(await fresh!.read(slug)).toEqual({ ...FILLED, message: `Kitchen ${n}` });
  });

  it('is found when the form is the first page after a cold start', async () => {
    setCacheScope('u-1');
    consultationDrafts.write('asha-rao', FILLED);
    // The app has just been started: it does not know yet who is signed in.
    setCacheScope(null);
    mockAuth = { state: { kind: 'loading' } };
    const page = (
      <SafeAreaProvider initialMetrics={metrics}>
        <ToastProvider>
          <ConsultationScreen slug="asha-rao" />
        </ToastProvider>
      </SafeAreaProvider>
    );
    render(page);
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByDisplayValue(FILLED.message)).toBeNull();
    setCacheScope('u-1');
    mockAuth = { state: { kind: 'signed_in', me: mockHomeowner } };
    screen.rerender(
      <SafeAreaProvider initialMetrics={metrics}>
        <ToastProvider>
          <ConsultationScreen slug="asha-rao" />
        </ToastProvider>
      </SafeAreaProvider>,
    );
    expect(await screen.findByDisplayValue(FILLED.message)).toBeTruthy();
    consultationDrafts.clear('asha-rao');
    setCacheScope(null);
  });

  it('keeps the answers when the send fails', async () => {
    consultationDrafts.write('asha-rao', FILLED);
    await show(<ConsultationScreen slug="asha-rao" />);
    mockRequest.mockRejectedValue(new Error('no answer'));
    await press('consultation-send');
    expect(screen.getByText('Could not send. Your answers are kept. Try again.')).toBeTruthy();
    expect(mockFiles.size).toBe(1);
  });

  it.each([1, 2, 3, 4, 5])(
    'try %i: a double press on Send is one request (HZ-09 AC-4)',
    async () => {
      consultationDrafts.write('asha-rao', FILLED);
      await show(<ConsultationScreen slug="asha-rao" />);
      // No answer yet: the second press lands while the first is on its way.
      let answer: (v: unknown) => void = () => undefined;
      mockRequest.mockReturnValue(
        new Promise((resolve) => {
          answer = resolve;
        }),
      );
      await act(async () => {
        fireEvent.press(screen.getByTestId('consultation-send'));
        fireEvent.press(screen.getByTestId('consultation-send'));
        await Promise.resolve();
      });
      // Both may leave the phone; with one key and one message id the server keeps one.
      expect(sent().length).toBeGreaterThan(0);
      expect(sent()[0]![1]!.idempotencyKey).toBeTruthy();
      expect((sent()[0]![1]!.body as { client_msg_id: string }).client_msg_id).toBeTruthy();
      expect(new Set(sent().map(([, o]) => o!.idempotencyKey)).size).toBe(1);
      expect(
        new Set(sent().map(([, o]) => (o!.body as { client_msg_id: string }).client_msg_id)).size,
      ).toBe(1);
      await act(async () => {
        answer({ conversation: { id: 'c1' } });
        await Promise.resolve();
      });
    },
  );

  it('sends a guest to sign in and back to the same answers', async () => {
    mockAuth = { state: { kind: 'signed_out' } };
    consultationDrafts.holdForSignIn('asha-rao', FILLED);
    await show(<ConsultationScreen slug="asha-rao" />);
    await press('consultation-send');
    expect(sent()).toHaveLength(0);
    expect(mockPush).toHaveBeenCalledWith('/sign-in');
    expect(isReturnPath('/messages/consultation/asha-rao')).toBe(true);
    expect(signInFlow.get().returnTo).toBe('/messages/consultation/asha-rao');
    expect(await consultationDrafts.read('asha-rao')).toMatchObject({ room: 'kitchen' });
  });

  it('AI-12 FR-9: a sign-in in between comes back with the concept', async () => {
    const concept = '99999999-9999-4999-8999-999999999999';
    mockAuth = { state: { kind: 'signed_out' } };
    consultationDrafts.holdForSignIn('asha-rao', FILLED);
    await show(<ConsultationScreen slug="asha-rao" conceptId={concept} />);
    await press('consultation-send');
    const back = `/messages/consultation/asha-rao?concept=${concept}`;
    expect(signInFlow.get().returnTo).toBe(back);
    expect(isReturnPath(back)).toBe(true);
    expect(isReturnPath('/messages/consultation/asha-rao?concept=https://x.example')).toBe(false);
  });

  // HZ-07 AC-7: signing in brings back the chosen action, the consultation request, every time.
  it.each([1, 2, 3, 4, 5])('run %i: a guest comes back to the request they began', async (n) => {
    const message = `Kitchen run ${n}`;
    mockAuth = { state: { kind: 'signed_out' } };
    consultationDrafts.holdForSignIn('asha-rao', { ...FILLED, message });
    await show(<ConsultationScreen slug="asha-rao" />);
    await press('consultation-send');
    const back = signInFlow.get().returnTo;
    expect(back).toBe('/messages/consultation/asha-rao');
    screen.unmount();
    mockAuth = { state: { kind: 'signed_in', me: mockHomeowner } };
    await show(<ConsultationScreen slug="asha-rao" />);
    expect(screen.getByDisplayValue(message)).toBeTruthy();
    mockRequest.mockResolvedValue({ conversation: { id: 'c1' } });
    await press('consultation-send');
    expect(sent()).toHaveLength(1);
  });
});

describe('before sending', () => {
  it('asks first when the message holds a phone number', async () => {
    consultationDrafts.write('asha-rao', { ...FILLED, message: 'Call 9876543210' });
    await show(<ConsultationScreen slug="asha-rao" />);
    await press('consultation-send');
    expect(sent()).toHaveLength(0);
  });

  it('asks a professional to switch to their homeowner profile', async () => {
    mockAuth = {
      state: { kind: 'signed_in', me: { ...mockHomeowner, active_role: 'professional' } },
    };
    consultationDrafts.write('asha-rao', FILLED);
    await show(<ConsultationScreen slug="asha-rao" />);
    await press('consultation-send');
    expect(sent()).toHaveLength(0);
    expect(screen.getByText('This needs your homeowner profile')).toBeTruthy();
  });

  it('starts with nothing ticked, and shares only what is ticked', async () => {
    mockShareOn = true;
    const project = { id: 'p-1', name: 'Rao home', role: 'owner', invite_id: null };
    mockRequest.mockImplementation((path) => {
      if (path.startsWith('/me/projects')) return Promise.resolve({ data: [project] });
      if (path.includes('/assets'))
        return Promise.resolve({
          data: ['Warm oak', 'Blue tiles'].map((title, i) => ({
            kind: 'board',
            available: true,
            ref_id: `b-${i}`,
            title,
          })),
        });
      if (path.startsWith('/home-projects/'))
        return Promise.resolve({ name: 'Rao home', brief: null, requirements: null, plans: [] });
      return Promise.resolve({ conversation: { id: 'c1' } });
    });
    consultationDrafts.write('asha-rao', FILLED);
    await show(<ConsultationScreen slug="asha-rao" />);
    await act(async () => {
      fireEvent.press(screen.getByLabelText(/Share a project, optional/));
      await Promise.resolve();
    });
    await act(async () => {
      fireEvent.press(await screen.findByLabelText('Rao home'));
      await Promise.resolve();
    });
    expect(await screen.findByText('Tick at least one thing to share.')).toBeTruthy();
    fireEvent.press(screen.getByText('Warm oak'));
    fireEvent.press(screen.getByText('Done'));
    await press('consultation-send');
    expect(sent()[0]![1]!.body).toMatchObject({
      project_share: { project_id: 'p-1', brief: false, board_ids: ['b-0'], plan_ids: [] },
    });
  });
});

describe('the project behind the request', () => {
  const project = { id: 'p-1', name: 'Rao home', role: 'owner', invite_id: null };
  const answer = (create: () => Promise<unknown>) =>
    mockRequest.mockImplementation((path) => {
      if (path.startsWith('/me/projects')) return Promise.resolve({ data: [project] });
      if (path.includes('kind=redesign_version'))
        return Promise.resolve({
          data: ['Warm study', 'Blue study'].map((title, i) => ({
            kind: 'redesign_version',
            made_with_ai: true,
            available: true,
            ref_id: `v-${i}`,
            title,
          })),
        });
      if (path.includes('/assets')) return Promise.resolve({ data: [] });
      if (path.startsWith('/home-projects/'))
        return Promise.resolve({ name: 'Rao home', brief: null, requirements: null, plans: [] });
      return create();
    });
  const ok = () => Promise.resolve({ conversation: { id: 'c1' } });

  it('leaves the project alone until "Update my project too" is ticked', async () => {
    answer(ok);
    consultationDrafts.write('asha-rao', FILLED);
    await show(<ConsultationScreen slug="asha-rao" />);
    const tick = await screen.findByLabelText('Update my project too');
    expect(tick.props.accessibilityState).toMatchObject({ checked: false });
    await press('consultation-send');
    expect(sent()[0]![1]!.body).toMatchObject({ home_project_id: 'p-1' });
    expect(sent()[0]![1]!.body).not.toHaveProperty('update_project');
    fireEvent.press(tick);
    await press('consultation-send');
    expect(sent()[1]![1]!.body).toMatchObject({ home_project_id: 'p-1', update_project: true });
    // Different answers are a different request.
    expect(sent()[1]![1]!.idempotencyKey).not.toBe(sent()[0]![1]!.idempotencyKey);
  });

  describe('what the project already knows', () => {
    const brief = {
      room_focus: 'kitchen',
      area_sqft: 120,
      budget_band: '5_to_15l',
      timeline: 'exploring',
      locality_id: MOCK_AREA,
      pincode: '122011',
    };
    const answerWith = (create: () => Promise<unknown>) =>
      mockRequest.mockImplementation((path) => {
        if (path.startsWith('/me/projects')) return Promise.resolve({ data: [project] });
        if (path.endsWith('/context'))
          return Promise.resolve({
            context_version: 1,
            project: { name: 'Rao home', kind: 'project' },
            request_brief: brief,
          });
        return create();
      });

    it('fills every field, marks it, and sends it without a word typed', async () => {
      mockContextOn = true;
      answerWith(ok);
      await show(<ConsultationScreen slug="asha-rao" />);
      expect(await screen.findAllByText('From your project')).toHaveLength(6);
      expect(screen.getByDisplayValue('120')).toBeTruthy();
      // What came from the project is not written to the kept answers.
      expect(await consultationDrafts.read('asha-rao')).toBeNull();
      await press('consultation-send');
      expect(sent()[0]![1]!.body).toMatchObject({
        room_type: 'kitchen',
        area_sqft: 120,
        budget_band: '5_to_15l',
        timeline: 'exploring',
        locality_id: MOCK_AREA,
        pincode: '122011',
      });
      expect(sent()[0]![1]!.body).not.toHaveProperty('update_project');
    });

    it('waits for the project before Send can be pressed, so an early tap is not lost', async () => {
      mockContextOn = true;
      let arrive: () => void = () => undefined;
      mockRequest.mockImplementation((path) => {
        if (path.startsWith('/me/projects')) return Promise.resolve({ data: [project] });
        if (path.endsWith('/context'))
          return new Promise((done) => {
            arrive = () =>
              done({
                context_version: 1,
                project: { name: 'Rao home', kind: 'project' },
                request_brief: brief,
              });
          });
        return ok();
      });
      await show(<ConsultationScreen slug="asha-rao" />);
      const state = () =>
        screen.getByTestId('consultation-send').props.accessibilityState as { busy?: boolean };
      expect(state()).toMatchObject({ busy: true });
      await press('consultation-send');
      expect(sent()).toHaveLength(0);
      await act(async () => {
        arrive();
        await Promise.resolve();
      });
      expect(state()).toMatchObject({ busy: false });
      await press('consultation-send');
      expect(sent()).toHaveLength(1);
    });

    it('shows no empty form while the project is on its way, so nothing jumps', async () => {
      mockContextOn = true;
      let arrive: () => void = () => undefined;
      mockRequest.mockImplementation((path) => {
        if (path.startsWith('/me/projects')) return Promise.resolve({ data: [project] });
        if (path.endsWith('/context'))
          return new Promise((done) => {
            arrive = () =>
              done({
                context_version: 1,
                project: { name: 'Rao home', kind: 'project' },
                request_brief: brief,
              });
          });
        return ok();
      });
      await show(<ConsultationScreen slug="asha-rao" />);
      expect(screen.queryByTestId('consultation-reply')).toBeNull();
      await act(async () => {
        arrive();
        await Promise.resolve();
      });
      expect(await screen.findAllByText('From your project')).toHaveLength(6);
    });

    it('opens the form anyway when the project takes too long', async () => {
      mockContextOn = true;
      mockRequest.mockImplementation(() => new Promise(() => undefined));
      await show(<ConsultationScreen slug="asha-rao" />);
      expect(screen.queryByTestId('consultation-reply')).toBeNull();
      expect(await screen.findByTestId('consultation-reply', {}, { timeout: 2500 })).toBeTruthy();
    });

    it('is filled in from its first frame when opened from a profile', async () => {
      mockContextOn = true;
      answerWith(ok);
      await show(<RequestConsultation slug="asha-rao" hidden={false} />);
      await waitFor(() =>
        expect(mockRequest.mock.calls.some(([p]) => p.endsWith('/context'))).toBe(true),
      );
      screen.unmount();
      // Five minutes on the profile, then the request is pressed.
      const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 5 * 60_000);
      // Nothing answers any more, the profile included: what shows was read before.
      mockRequest.mockImplementation(() => new Promise(() => undefined));
      mockRead = { data: null, status: 'loading', retry: () => undefined };
      await show(<ConsultationScreen slug="asha-rao" />);
      expect(screen.getAllByText('From your project')).toHaveLength(6);
      expect(screen.getByTestId('consultation-send').props.accessibilityState).toMatchObject({
        disabled: true,
      });
      // The reply line's place is held already, so nothing below it moves when it arrives.
      expect(screen.getByTestId('consultation-reply-wait')).toBeTruthy();
      now.mockRestore();
    });

    it('reads nothing ahead for a guest, or where contact is not possible', async () => {
      mockContextOn = true;
      answerWith(ok);
      await show(<RequestConsultation slug="asha-rao" hidden />);
      screen.unmount();
      mockAuth = { state: { kind: 'signed_out' } };
      await show(<RequestConsultation slug="asha-rao" hidden={false} />);
      // The usage count goes out on its own timer, whoever is looking; only reads matter here.
      expect(mockRequest.mock.calls.filter(([path]) => path !== '/events')).toEqual([]);
    });

    it('does not hold a finished form, or one whose project could not be read', async () => {
      mockContextOn = true;
      mockRequest.mockImplementation((path) =>
        path.startsWith('/me/projects') ? new Promise(() => undefined) : ok(),
      );
      consultationDrafts.write('asha-rao', FILLED);
      await show(<ConsultationScreen slug="asha-rao" />);
      expect(screen.getByTestId('consultation-send').props.accessibilityState).toMatchObject({
        busy: false,
      });
      screen.unmount();
      consultationDrafts.clear('asha-rao');
      mockRequest.mockImplementation((path) =>
        path.startsWith('/me/projects') ? Promise.reject(new Error('down')) : ok(),
      );
      await show(<ConsultationScreen slug="asha-rao" />);
      expect(screen.getByTestId('consultation-send').props.accessibilityState).toMatchObject({
        busy: false,
      });
    });

    it('keeps what was typed here over the project, and an emptied field stays empty', async () => {
      mockContextOn = true;
      answerWith(ok);
      await show(<ConsultationScreen slug="asha-rao" />);
      await screen.findAllByText('From your project');
      fireEvent.changeText(screen.getByDisplayValue('120'), '90');
      fireEvent.changeText(screen.getByDisplayValue('122011'), '');
      expect(screen.getAllByText('From your project')).toHaveLength(4);
      await press('consultation-send');
      expect(sent()[0]![1]!.body).toMatchObject({ area_sqft: 90, room_type: 'kitchen' });
      expect(sent()[0]![1]!.body).not.toHaveProperty('pincode');
    });

    it('asks for nothing while the project context switch is off', async () => {
      answerWith(ok);
      await show(<ConsultationScreen slug="asha-rao" />);
      expect(mockRequest.mock.calls.some(([p]) => p.endsWith('/context'))).toBe(false);
      expect(screen.queryByText('From your project')).toBeNull();
    });
  });

  it('starts every tick again when the project behind the request changes', async () => {
    mockShareOn = true;
    const projects = [project, { ...project, id: 'p-2', name: 'Sen home' }];
    mockRequest.mockImplementation((path) => {
      if (path.startsWith('/me/projects')) return Promise.resolve({ data: projects });
      if (path.includes('kind=board'))
        return Promise.resolve({
          data: [{ kind: 'board', available: true, ref_id: 'b-0', title: 'Warm oak' }],
        });
      if (path.includes('/assets')) return Promise.resolve({ data: [] });
      if (path.startsWith('/home-projects/'))
        return Promise.resolve({ name: 'x', brief: null, requirements: null, plans: [] });
      return ok();
    });
    const updateTick = () => screen.getByLabelText('Update my project too');
    const choose = async (opener: () => ReturnType<typeof screen.getByText>, name: string) => {
      await act(async () => {
        fireEvent.press(opener());
        await Promise.resolve();
      });
      await act(async () => {
        fireEvent.press(await screen.findByLabelText(name));
        await Promise.resolve();
      });
      // No tick carried over from the project before.
      expect(await screen.findByText('Tick at least one thing to share.')).toBeTruthy();
      fireEvent.press(screen.getByText('Warm oak'));
      fireEvent.press(screen.getByText('Done'));
    };
    consultationDrafts.write('asha-rao', FILLED);
    await show(<ConsultationScreen slug="asha-rao" />);
    await screen.findByLabelText('Update my project too');
    fireEvent.press(updateTick());
    expect(updateTick().props.accessibilityState).toMatchObject({ checked: true });
    await choose(() => screen.getByLabelText(/Share a project, optional/), 'Sen home');
    expect(updateTick().props.accessibilityState).toMatchObject({ checked: false });
    await press('consultation-send');
    expect(sent()[0]![1]!.body).toMatchObject({ home_project_id: 'p-2' });
    expect(sent()[0]![1]!.body).not.toHaveProperty('update_project');
    // Back to the first project: still not ticked.
    await choose(() => screen.getAllByText('Change')[0]!, 'Rao home');
    expect(updateTick().props.accessibilityState).toMatchObject({ checked: false });
  });

  describe('AI-12 FR-9: a concept brought along from "Ask a professional"', () => {
    const NOTE = 'This is a concept picture, not a plan.';
    /** `v-1` is on the project; `v-9` is on it only once it has been saved there. */
    const withTarget = (saved: { now: boolean }) => {
      answer(ok);
      const base = mockRequest.getMockImplementation()!;
      mockRequest.mockImplementation((path, opts) => {
        if (path.startsWith('/me/ai-selections/target'))
          return Promise.resolve({ project, selection: null, rooms: [], projects: [project] });
        if (path === '/home-projects/p-1/ai-selections') {
          saved.now = true;
          return Promise.resolve({});
        }
        if (path.includes('kind=redesign_version') && saved.now)
          return Promise.resolve({
            data: [
              {
                kind: 'redesign_version',
                made_with_ai: true,
                available: true,
                ref_id: 'v-9',
                title: 'New study',
              },
            ],
          });
        return base(path, opts);
      });
    };

    it('is attached with its note, and both go with the request', async () => {
      mockShareOn = true;
      withTarget({ now: false });
      consultationDrafts.write('asha-rao', { ...FILLED, message: 'Can we do this?' });
      await show(<ConsultationScreen slug="asha-rao" conceptId="v-1" />);
      expect(await screen.findByText('• Tatva AI concept, Blue study')).toBeTruthy();
      expect(screen.getByLabelText(/Your message/).props.value).toBe(`Can we do this?\n\n${NOTE}`);
      await press('consultation-send');
      expect(sent()[0]![1]!.body).toMatchObject({
        home_project_id: 'p-1',
        concept_version_ids: ['v-1'],
        message: `Can we do this?\n\n${NOTE}`,
      });
      expect(sent()[0]![1]!.body).not.toHaveProperty('project_share');
    });

    it('goes, with its note, when the member takes it off', async () => {
      mockShareOn = true;
      withTarget({ now: false });
      consultationDrafts.write('asha-rao', FILLED);
      await show(<ConsultationScreen slug="asha-rao" conceptId="v-1" />);
      await screen.findByText('• Tatva AI concept, Blue study');
      fireEvent.press(screen.getAllByText('Remove').at(-1)!);
      await press('consultation-send');
      expect(sent()[0]![1]!.body).not.toHaveProperty('concept_version_ids');
      // Only the note goes: the member's own words stay as they were.
      expect(sent()[0]![1]!.body).toMatchObject({ message: FILLED.message });
    });

    it('is saved to the project only when pressed, then attached', async () => {
      mockShareOn = true;
      const saved = { now: false };
      withTarget(saved);
      consultationDrafts.write('asha-rao', FILLED);
      await show(<ConsultationScreen slug="asha-rao" conceptId="v-9" />);
      expect(await screen.findByText(/Your concept is not in Rao home yet/)).toBeTruthy();
      expect(saved.now).toBe(false);
      await press('consultation-save-concept');
      expect(await screen.findByText('• Tatva AI concept, New study')).toBeTruthy();
      const write = mockRequest.mock.calls.find(([p]) => p === '/home-projects/p-1/ai-selections')!;
      expect(write[1]!.body).toEqual({ redesign_version_id: 'v-9', role: 'concept' });
    });

    it('asks for nothing while sharing with an enquiry is off', async () => {
      withTarget({ now: false });
      consultationDrafts.write('asha-rao', FILLED);
      await show(<ConsultationScreen slug="asha-rao" conceptId="v-1" />);
      await press('consultation-send');
      expect(mockRequest.mock.calls.some(([p]) => p.startsWith('/me/ai-selections'))).toBe(false);
      expect(sent()[0]![1]!.body).not.toHaveProperty('concept_version_ids');
    });
  });

  it('shares only the ticked concept, and says so when it is still being checked', async () => {
    mockShareOn = true;
    answer(() => Promise.reject(new ApiError('AI_OUTPUT_UNDER_REVIEW', 409, 'req')));
    consultationDrafts.write('asha-rao', FILLED);
    await show(<ConsultationScreen slug="asha-rao" />);
    await act(async () => {
      fireEvent.press(screen.getByLabelText(/Share a project, optional/));
      await Promise.resolve();
    });
    await act(async () => {
      fireEvent.press(await screen.findByLabelText('Rao home'));
      await Promise.resolve();
    });
    fireEvent.press(await screen.findByLabelText('Warm study'));
    fireEvent.press(screen.getByText('Done'));
    expect(screen.getByText('• Tatva AI concept, Warm study')).toBeTruthy();
    await press('consultation-send');
    const body = sent()[0]![1]!.body;
    expect(body).toMatchObject({ home_project_id: 'p-1', concept_version_ids: ['v-0'] });
    expect(body).not.toHaveProperty('project_share');
    expect(screen.getByText(/still being checked/)).toBeTruthy();
  });
});

describe('the day of a time', () => {
  it('offers Today, Tomorrow, Weekend and another date, up to 90 days ahead', async () => {
    const picked = jest.fn();
    await show(<DayChoice value={null} onChange={picked} />);
    const days = consultationDays(todayHere());
    for (const d of days) expect(screen.getByLabelText(d.label)).toBeTruthy();
    fireEvent.press(screen.getByTestId('day-weekend'));
    expect(picked).toHaveBeenLastCalledWith(days.at(-1)!.date);
    expect(screen.queryByTestId('day-date')).toBeNull();

    fireEvent.press(screen.getByTestId('day-other'));
    expect(picked).toHaveBeenLastCalledWith(null);
    // Thirty days ahead: a day the old list of seven never offered.
    const later = new Date();
    later.setDate(later.getDate() + 30);
    const typeDate = (d: Date) => {
      fireEvent.changeText(screen.getByTestId('day-date-day'), String(d.getDate()));
      fireEvent.press(screen.getByLabelText(/^Month/));
      fireEvent.press(screen.getByText(MONTH_NAMES[d.getMonth()]!));
      fireEvent.changeText(screen.getByTestId('day-date-year'), String(d.getFullYear()));
    };
    typeDate(later);
    expect(picked).toHaveBeenLastCalledWith(todayHere(later));
    fireEvent.changeText(screen.getByTestId('day-date-year'), '2099');
    expect(picked).toHaveBeenLastCalledWith(null);
    expect(screen.getByText(CONSULT_COPY.dayRange)).toBeTruthy();
  });

  it('offers only what is left of today, and all of tomorrow', () => {
    // 28 Dec 2026, 13:00 in India: the morning is over. 21:30: so is the day.
    const at = (iso: string) =>
      jest.useFakeTimers({
        now: new Date(iso),
        doNotFake: ['setTimeout', 'setInterval', 'setImmediate', 'queueMicrotask', 'nextTick'],
      });
    try {
      at('2026-12-28T07:30:00Z');
      expect(partOptions('2026-12-28').map((o) => o.value)).toEqual(['afternoon', 'evening']);
      expect(partOptions('2026-12-29')).toHaveLength(3);
      expect(partOptions(null)).toHaveLength(3);
      at('2026-12-28T16:00:00Z');
      expect(partOptions('2026-12-28')).toEqual([]);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('taking a time off while another date is being typed', () => {
  it('keeps the date on the screen, so nothing unseen is added', async () => {
    const day = consultationDays(todayHere()).at(-1)!.date;
    consultationDrafts.write('asha-rao', { ...FILLED, windows: [{ date: day, part: 'morning' }] });
    await show(<ConsultationScreen slug="asha-rao" />);
    fireEvent.press(await screen.findByTestId('day-other'));
    fireEvent.changeText(screen.getByTestId('day-date-day'), '5');
    fireEvent.press(screen.getByText('Remove'));
    expect(screen.queryByText('Remove')).toBeNull();
    expect(screen.getByTestId('day-date-day').props.value).toBe('5');
  });
});

describe('the request on the conversation', () => {
  const day = dayOptions()[2]!.value;
  const request = {
    id: 'r-1',
    status: 'requested',
    accepted_window: null,
    windows: [
      { date: '2020-01-01', part: 'morning' },
      { date: day, part: 'evening' },
    ],
  };
  const card = (over: object = {}) => (
    <ConsultationCard
      conversationId="c1"
      pro
      canAnswer
      offline={false}
      version="1"
      onAnswered={jest.fn()}
      {...over}
    />
  );

  it('lets the professional accept a time that is still ahead', async () => {
    mockRequest.mockImplementation((_p, o) =>
      Promise.resolve(
        o?.method === 'POST'
          ? { ...request, status: 'accepted', accepted_window: request.windows[1] }
          : request,
      ),
    );
    await show(card());
    await press('consultation-answer');
    await press('consultation-accept-0');
    // Only this path: the usage events of the tests before are posted 5 s after the first one.
    const answered = () => mockRequest.mock.calls.filter(([p]) => p.endsWith('/respond'));
    expect(answered()).toEqual([]);
    await press('consultation-accept-1');
    expect(mockRequest).toHaveBeenCalledWith(
      '/conversations/c1/consultation/respond',
      expect.objectContaining({ body: { action: 'accept', request_id: 'r-1', window_index: 1 } }),
    );
    expect(screen.getByTestId('consultation-status').props.children).toMatch(/^You accepted/);
    expect(screen.queryByTestId('consultation-answer')).toBeNull();
  });

  it('shows the newer request, in words, when the answer was for an older one', async () => {
    const newer = { ...request, id: 'r-2', windows: [{ date: day, part: 'afternoon' }] };
    let now: object = request;
    mockRequest.mockImplementation((_p, o) => {
      if (o?.method !== 'POST') return Promise.resolve(now);
      now = newer;
      return Promise.reject(new ApiError('INVALID_STATE', 409, 'req', { reason: 'newer_request' }));
    });
    await show(card());
    await press('consultation-answer');
    await press('consultation-accept-1');
    expect(screen.getByText(CONSULT_ANSWER.newer)).toBeTruthy();
    // The times on the sheet are the newer request's, and the next answer names it.
    expect(screen.queryByTestId('consultation-accept-1')).toBeNull();
    await press('consultation-accept-0');
    expect(mockRequest).toHaveBeenCalledWith(
      '/conversations/c1/consultation/respond',
      expect.objectContaining({ body: { action: 'accept', request_id: 'r-2', window_index: 0 } }),
    );
  });

  it('says a newer request came only when the server gives that reason', () => {
    const refused = (details?: Record<string, unknown>) =>
      answerProblem(new ApiError('INVALID_STATE', 409, 'req', details));
    expect(refused({ reason: 'newer_request' })).toBe(CONSULT_ANSWER.newer);
    expect(refused({ reason: 'something_else' })).toBe(CONSULT_ANSWER.failed);
    expect(refused()).toBe(CONSULT_ANSWER.failed);
    expect(answerProblem(new Error('no answer'))).toBe(CONSULT_ANSWER.failed);
  });

  it('gives the homeowner the status and no answer button', async () => {
    mockRequest.mockResolvedValue(request);
    await show(card({ pro: false }));
    expect(screen.getByText('Waiting for their answer')).toBeTruthy();
    expect(screen.queryByTestId('consultation-answer')).toBeNull();
  });

  it('does not wait for a sample professional', async () => {
    mockRequest.mockResolvedValue(request);
    await show(card({ pro: false, sample: true }));
    expect(screen.getByText('Sent to a sample profile. Nobody will answer.')).toBeTruthy();
    expect(screen.queryByText('Waiting for their answer')).toBeNull();
  });

  it('draws nothing when the conversation holds no request', async () => {
    mockRequest.mockRejectedValue(new Error('404'));
    await show(card());
    expect(screen.queryByTestId('consultation-card')).toBeNull();
  });
});

/** The tree as drawn. React's generated field ids differ between two renders, so they are levelled. */
const tree = () => JSON.stringify(screen.toJSON()).replace(/_r_[0-9a-z]+_/g, '_id_');

describe('INT-01 AC-4 and AC-7: the project chip on the enquiry', () => {
  const HOME = '11111111-1111-4111-8111-111111111112';
  const context = {
    context_version: 1,
    project: { id: HOME, name: 'Rao home', kind: 'project' },
    place: { city: 'Indore' },
  };
  const serve = () =>
    mockRequest.mockImplementation((path) => {
      if (path.startsWith('/me/projects'))
        return Promise.resolve({
          data: [{ id: HOME, name: 'Rao home', role: 'owner', invite_id: null }],
        });
      if (path.startsWith(`/home-projects/${HOME}/context`)) return Promise.resolve(context);
      return Promise.resolve({ data: [] });
    });
  const open = async () => {
    serve();
    await show(<ConsultationScreen slug="asha-rao" />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  };
  afterEach(() => {
    mockContextOn = false;
  });

  it('names the project the request is linked to', async () => {
    mockAuth = { state: { kind: 'signed_in', me: mockHomeowner } };
    mockContextOn = true;
    forgetProjectContext(HOME);
    await open();
    expect(await screen.findByText('Rao home, Indore')).toBeTruthy();
  });

  it('with the switch off the screen is as it was without the chip', async () => {
    mockAuth = { state: { kind: 'signed_in', me: mockHomeowner } };
    await open();
    expect(screen.queryByTestId(/^project-chip/)).toBeNull();
    const off = tree();
    screen.unmount();
    const without = jest.spyOn(Chip, 'ProjectChip').mockImplementation(() => null);
    await open();
    expect(tree()).toBe(off);
    without.mockRestore();
  });
});

describe('opened from the notes of a moodboard (MB-07 FR-6)', () => {
  const BOARD = '99999999-9999-4999-8999-999999999999';
  const NOTES = 'Sofa: Darker\nWall: Damp';
  const notes = (answer: () => Promise<unknown>) =>
    mockRequest.mockImplementation((path) =>
      path === `/canvas/documents/${BOARD}/notes-summary`
        ? answer()
        : Promise.resolve({ data: [] }),
    );
  const lines = { lines: [{ line: 'Sofa: Darker' }, { line: 'Wall: Damp' }] };
  const open = () => show(<ConsultationScreen slug="asha-rao" notesFrom={BOARD} />);

  it('the notes are the message, marked, kept, and changed before sending', async () => {
    notes(() => Promise.resolve(lines));
    await open();
    const box = await screen.findByDisplayValue(NOTES);
    expect(screen.getByText(new RegExp(CONSULT_COPY.fromNotes(2, 2)))).toBeTruthy();
    expect(await consultationDrafts.read('asha-rao')).toMatchObject({ message: NOTES });
    fireEvent.changeText(box, 'Sofa: Darker, please');
    expect(screen.queryByText(new RegExp(CONSULT_COPY.fromNotes(2, 2)))).toBeNull();
    // Their own words stay; the notes can come back only when asked for.
    fireEvent.press(screen.getByText(CONSULT_COPY.notesUse));
    expect(screen.getByDisplayValue(NOTES)).toBeTruthy();
  });

  it('a message written before stays, with the notes on offer', async () => {
    consultationDrafts.write('asha-rao', FILLED);
    notes(() => Promise.resolve(lines));
    await open();
    expect(await screen.findByText(CONSULT_COPY.notesUse)).toBeTruthy();
    expect(screen.getByDisplayValue('An L-shaped kitchen.')).toBeTruthy();
    expect(screen.queryByDisplayValue(NOTES)).toBeNull();
  });

  it('says when the notes did not load, and loads them again', async () => {
    let ok = false;
    notes(() => (ok ? Promise.resolve(lines) : Promise.reject(new Error('down'))));
    await open();
    expect(await screen.findByText(CONSULT_COPY.notesFailed)).toBeTruthy();
    ok = true;
    fireEvent.press(screen.getByText(CONSULT_COPY.notesRetry));
    expect(await screen.findByDisplayValue(NOTES)).toBeTruthy();
  });
});
