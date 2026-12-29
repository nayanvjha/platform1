import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { MemberRemoval, MemberRightsCase } from '@tatva/contracts';
import { DECISIONS, RIGHTS_CASES } from '@tatva/core';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ToastProvider } from '@/components/Overlays';
import { DecisionsScreen } from '@/components/safety/DecisionsScreen';
import type * as ApiModule from '@/lib/api';

/** PT-10 part 3 on the phone: decisions about my content and the one second look. FIXTURES only. */
type RequestOpts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, RequestOpts?]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return {
    ...actual,
    api: { request: (path: string, opts?: RequestOpts) => mockRequest(path, opts) },
  };
});
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: () => true, push: jest.fn(), replace: jest.fn() },
}));
const { ApiError } = jest.requireActual<typeof ApiModule>('@/lib/api');

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const item = (n: number, over: Partial<MemberRemoval> = {}): MemberRemoval => ({
  id: id(n),
  content: 'project',
  title: 'TEST Kitchen',
  reason: 'We hid it because of spam.',
  decided_at: '2026-12-20T10:00:00.000Z',
  can_appeal: true,
  appeal: null,
  ...over,
});
const asked = { state: 'requested', requested_at: '2026-12-21T10:00:00.000Z', decided_at: null };

let list: MemberRemoval[] | Error;
let onAppeal: () => Promise<unknown>;
beforeEach(() => {
  list = [item(1)];
  onAppeal = () => {
    list = [item(1, { can_appeal: false, appeal: asked as MemberRemoval['appeal'] })];
    return Promise.resolve({});
  };
  mockRequest.mockReset();
  mockRequest.mockImplementation((path, opts) =>
    opts?.method === 'POST'
      ? onAppeal()
      : list instanceof Error
        ? Promise.reject(list)
        : Promise.resolve({ data: list }),
  );
});

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const flush = () =>
  act(async () => {
    for (let i = 0; i < 12; i += 1) await Promise.resolve();
  });
const show = async (props: { decisions?: boolean; rights?: boolean } = {}) => {
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ToastProvider>
        <DecisionsScreen {...props} />
      </ToastProvider>
    </SafeAreaProvider>,
  );
  await flush();
};
const ask = async (words: string) => {
  fireEvent.press(screen.getByTestId(`decision-ask-${id(1)}`));
  await flush();
  fireEvent.changeText(screen.getByLabelText(DECISIONS.reason), words);
  fireEvent.press(screen.getByTestId('appeal-send'));
  await flush();
};

it('says what, why and when, then sends one appeal and reads the list again', async () => {
  await show();
  expect(screen.getByText('Your project, TEST Kitchen')).toBeTruthy();
  expect(screen.getByText('We hid it because of spam.')).toBeTruthy();
  await ask('  TEST it is my own work  ');
  expect(mockRequest).toHaveBeenCalledWith(
    `/me/removals/${id(1)}/appeal`,
    expect.objectContaining({ method: 'POST', body: { reason: 'TEST it is my own work' } }),
  );
  expect(screen.getByText(DECISIONS.state.requested)).toBeTruthy();
  expect(screen.queryByTestId(`decision-ask-${id(1)}`)).toBeNull();
});

it('keeps the words when sending fails, and says why', async () => {
  onAppeal = () => Promise.reject(new Error('offline'));
  await show();
  await ask('TEST words');
  expect(screen.getByText(DECISIONS.sendFailed)).toBeTruthy();
  expect(screen.getByLabelText(DECISIONS.reason).props.value).toBe('TEST words');
});

it('says when it was already asked', async () => {
  onAppeal = () => Promise.reject(new ApiError('APPEAL_EXISTS', 409, 'req'));
  await show();
  await ask('TEST words');
  expect(screen.getByText(DECISIONS.exists)).toBeTruthy();
});

it('offers no second look on a decided or unappealable decision', async () => {
  list = [
    item(1, {
      can_appeal: false,
      appeal: { state: 'upheld', requested_at: asked.requested_at, decided_at: asked.requested_at },
    }),
    item(2, { can_appeal: false, content: 'message', title: null }),
  ];
  await show();
  expect(screen.getByText(DECISIONS.state.upheld)).toBeTruthy();
  expect(screen.getByText('Your message')).toBeTruthy();
  expect(screen.queryByText(DECISIONS.ask)).toBeNull();
});

it('has an empty state, and a failed state that tries again', async () => {
  list = new Error('down');
  await show();
  expect(screen.getByText(DECISIONS.failed)).toBeTruthy();
  list = [];
  fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  await flush();
  expect(screen.getByText(DECISIONS.empty)).toBeTruthy();
});

describe('complaints waiting for my answer (PT-10 FR-6)', () => {
  const open = (n: number, over: Partial<MemberRightsCase> = {}): MemberRightsCase => ({
    id: id(n),
    content: 'photo',
    title: 'TEST Hall',
    received_at: '2026-12-20T10:00:00.000Z',
    answered_at: null,
    ...over,
  });
  let cases: MemberRightsCase[] | Error;
  let onAnswer: () => Promise<unknown>;
  beforeEach(() => {
    cases = [open(7)];
    onAnswer = () => {
      cases = [open(7, { answered_at: '2026-12-23T10:00:00.000Z' })];
      return Promise.resolve({});
    };
    mockRequest.mockImplementation((path, opts) => {
      if (opts?.method === 'POST') return onAnswer();
      const answer = path === '/me/rights-cases' ? cases : list;
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve({ data: answer });
    });
  });
  const open7 = async () => {
    fireEvent.press(screen.getByTestId(`rights-answer-${id(7)}`));
    await flush();
  };

  it('says what is hidden, and never "No decisions" beside it', async () => {
    cases = [open(7, { held: true }), open(8, { held: false })];
    list = [];
    await show({ rights: true });
    expect(screen.getAllByText(RIGHTS_CASES.held)).toHaveLength(1);
    expect(screen.queryByText(DECISIONS.empty)).toBeNull();
    screen.unmount();
    cases = [];
    await show({ rights: true });
    expect(screen.getByText(DECISIONS.empty)).toBeTruthy();
  });

  it('is not read while its switch is off', async () => {
    await show();
    expect(mockRequest.mock.calls.map((c) => c[0])).toEqual(['/me/removals']);
  });

  it('needs the words and the ticked statement, then sends one answer and says it was answered', async () => {
    await show({ rights: true });
    expect(screen.getByText('Your photo in TEST Hall')).toBeTruthy();
    await open7();
    fireEvent.changeText(screen.getByLabelText(RIGHTS_CASES.text), '  TEST I took it  ');
    fireEvent.press(screen.getByTestId('rights-send'));
    await flush();
    expect(mockRequest.mock.calls.some((c) => c[1]?.method === 'POST')).toBe(false);
    fireEvent.press(screen.getByLabelText(RIGHTS_CASES.statement));
    fireEvent.press(screen.getByTestId('rights-send'));
    await flush();
    expect(mockRequest).toHaveBeenCalledWith(
      `/me/removals/${id(7)}/counter-notice`,
      expect.objectContaining({
        method: 'POST',
        body: { text: 'TEST I took it', statement: true },
      }),
    );
    expect(screen.getByText(/You answered on/)).toBeTruthy();
    expect(screen.queryByTestId(`rights-answer-${id(7)}`)).toBeNull();
  });

  it('keeps the words when sending fails; says when it was decided meanwhile', async () => {
    onAnswer = () => Promise.reject(new Error('down'));
    await show({ rights: true });
    await open7();
    fireEvent.changeText(screen.getByLabelText(RIGHTS_CASES.text), 'TEST words');
    fireEvent.press(screen.getByLabelText(RIGHTS_CASES.statement));
    fireEvent.press(screen.getByTestId('rights-send'));
    await flush();
    expect(screen.getByText(RIGHTS_CASES.sendFailed)).toBeTruthy();
    expect(screen.getByLabelText(RIGHTS_CASES.text).props.value).toBe('TEST words');
    onAnswer = () => Promise.reject(new ApiError('REMOVAL_RESOLVED', 409, 'req'));
    fireEvent.press(screen.getByTestId('rights-send'));
    await flush();
    expect(screen.getByText(RIGHTS_CASES.closed)).toBeTruthy();
  });

  it('one part failing or switched off never hides the other', async () => {
    cases = new Error('down');
    await show({ rights: true });
    expect(screen.getByText(RIGHTS_CASES.failed)).toBeTruthy();
    expect(screen.getByText('Your project, TEST Kitchen')).toBeTruthy();
    screen.unmount();
    cases = [open(7)];
    list = new ApiError('NOT_FOUND', 404, 'req');
    await show({ rights: true, decisions: false });
    expect(screen.getByText('Your photo in TEST Hall')).toBeTruthy();
    expect(screen.queryByText(DECISIONS.failed)).toBeNull();
    screen.unmount();
    cases = [];
    await show({ rights: true, decisions: false });
    expect(screen.getByText(RIGHTS_CASES.empty)).toBeTruthy();
  });
});
