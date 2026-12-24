import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type React from 'react';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import ClaimsScreen from '@/app/pro/claims';
import { ToastProvider } from '@/components/Overlays';
import type * as ApiModule from '@/lib/api';
import { stateOf, valueProblem } from '@/lib/pro-claims';

// HZ-03 part 3: the professional's claims on the phone (tests live outside src/app so expo-router
// never treats them as routes). States in words, reasons in plain words, only staff verify.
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
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  useFocusEffect: (cb: () => void) => jest.requireActual<typeof React>('react').useEffect(cb, []),
  useNavigation: () => ({ addListener: () => () => undefined, dispatch: jest.fn() }),
}));
let mockOffline = false;
const mockClaimBanner = jest.fn(() => () => undefined);
jest.mock('@/components/States', () => ({
  ...jest.requireActual<object>('@/components/States'),
  useOffline: () => mockOffline,
  claimOfflineBanner: () => mockClaimBanner(),
}));
const mockPick = jest.fn<Promise<unknown>, unknown[]>();
const mockUpload = jest.fn<Promise<unknown>, unknown[]>();
jest.mock('@/lib/upload', () => ({
  pickImage: (...a: unknown[]) => mockPick(...a),
  uploadFile: (...a: unknown[]) => mockUpload(...a),
  failureMessage: () => 'The upload stopped. Check your connection and try again.',
}));
let mockOn = true;
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({
    state: { kind: 'signed_in', me: { active_role: 'professional' } },
    setMe: jest.fn(),
  }),
}));
jest.mock('@/lib/features', () => ({
  useFeatures: () => ({}),
  featureOn: (_f: unknown, id: string) => mockOn && id === 'mvx_pro_claims',
}));

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const claim = (over: Record<string, unknown>) => ({
  id: id(1),
  kind: 'coa',
  value: 'CA/2019/12345',
  state: 'self_declared',
  evidence_file_id: null,
  decided_on: null,
  reason_code: null,
  ...over,
});
const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const show = async () => {
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <ToastProvider>
        <ClaimsScreen />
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
  mockPick.mockReset();
  mockUpload.mockReset();
  mockOn = true;
});

describe('claim states and values', () => {
  it('says each state in words, with the reason in plain words', () => {
    expect(stateOf(null).word).toBe('Not provided');
    expect(stateOf(claim({ state: 'submitted' }) as never).word).toBe(
      'Submitted, waiting for Tatva',
    );
    expect(stateOf(claim({ state: 'verified', decided_on: '2026-12-12' }) as never).word).toMatch(
      /^Verified by Tatva on /,
    );
    const rejected = stateOf(claim({ state: 'rejected', reason_code: 'name_mismatch' }) as never);
    expect(rejected).toMatchObject({ word: 'Not accepted', next: 'Resubmit' });
    expect(rejected.reason).toBe('The name on the document does not match your profile.');
    expect(
      stateOf(claim({ state: 'rejected', reason_code: 'unknown_code' }) as never).reason,
    ).toMatch(/^Tatva could not confirm this/);
  });
  it('refuses a malformed COA number or GSTIN before sending', () => {
    expect(valueProblem('coa', 'COA-1')).toBe('A COA number looks like CA/2019/12345.');
    expect(valueProblem('gstin', '27aapfu0939f1zv')).toBeNull();
    expect(valueProblem('experience_years', '120')).toMatch(/whole number/);
  });
});

describe('Your claims screen', () => {
  it('lists required claims first with their states, and submits a fix for checking', async () => {
    mockRequest.mockImplementation((_path, opts) =>
      Promise.resolve({
        claims:
          opts?.method === 'PUT'
            ? [claim({ state: 'submitted', value: 'CA/2020/54321' })]
            : [claim({ state: 'rejected', reason_code: 'number_mismatch' })],
        required: ['coa'],
      }),
    );
    await show();
    expect(
      screen.getByText('Council of Architecture registration (required for your trade)'),
    ).toBeTruthy();
    expect(screen.getByText('Not accepted')).toBeTruthy();
    expect(screen.getByText('The number does not match the document.')).toBeTruthy();
    expect(screen.getAllByText('Not provided').length).toBe(4);

    await press('Resubmit');
    fireEvent.changeText(screen.getByLabelText('COA registration number'), 'COA-1');
    await press('Submit for checking');
    expect(screen.getByText('A COA number looks like CA/2019/12345.')).toBeTruthy();
    expect(mockRequest).toHaveBeenCalledTimes(1);

    fireEvent.changeText(screen.getByLabelText('COA registration number'), 'ca/2020/54321');
    await press('Submit for checking');
    const [path, opts] = mockRequest.mock.calls.at(-1)!;
    expect(path).toBe('/professionals/me/claims');
    expect(opts).toMatchObject({
      method: 'PUT',
      body: { id: expect.any(String) as string, kind: 'coa', value: 'CA/2020/54321', submit: true },
    });
    expect(screen.getByText('Submitted, waiting for Tatva')).toBeTruthy();
  });

  it('puts the status under the title, so a long one never squeezes it', async () => {
    mockRequest.mockResolvedValue({
      claims: [claim({ state: 'verified', decided_on: '2026-12-16' })],
      required: ['coa'],
    });
    await show();
    const status = screen.getByTestId('claim-status-coa');
    expect(status).toHaveTextContent(/^Verified by Tatva on /);
    expect(status).not.toHaveTextContent(/Council of Architecture/);
    let card = status.parent;
    while (card && (typeof card.type !== 'string' || card.props.testID === status.props.testID))
      card = card.parent;
    expect(card).toBeTruthy();
    expect(StyleSheet.flatten(card!.props.style as object)).not.toMatchObject({
      flexDirection: 'row',
    });
  });

  it('says why when a rejected claim cannot be sent back again yet', async () => {
    const { ApiError } = jest.requireActual<typeof ApiModule>('@/lib/api');
    mockRequest.mockImplementation((_path, opts) =>
      opts?.method === 'PUT'
        ? Promise.reject(new ApiError('RATE_LIMITED', 429, 'req-1'))
        : Promise.resolve({
            claims: [claim({ state: 'rejected', reason_code: 'number_mismatch' })],
            required: ['coa'],
          }),
    );
    await show();
    await press('Resubmit');
    await press('Submit for checking');
    expect(screen.getByText(/sent this claim back 3 times in 30 days/)).toBeTruthy();
  });

  it('attaches a photo of the document and sends its file id with the claim', async () => {
    mockRequest.mockResolvedValueOnce(
      JSON.parse(
        JSON.stringify({
          claims: [claim({ state: 'rejected', reason_code: 'number_mismatch' })],
          required: ['coa'],
        }),
      ),
    );
    mockPick.mockResolvedValue({ uri: 'file:///c.jpg', width: 100, height: 100 });
    mockUpload.mockResolvedValue({ fileId: id(9) });
    await show();
    await press('Resubmit');
    await press('Choose a photo');
    expect(mockUpload).toHaveBeenCalledWith(expect.anything(), 'verification');
    expect(screen.getByText(/A photo is attached/)).toBeTruthy();
    mockRequest.mockResolvedValueOnce({
      claims: [claim({ state: 'submitted', evidence_file_id: id(9) })],
      required: ['coa'],
    });
    fireEvent.changeText(screen.getByLabelText('COA registration number'), 'ca/2020/54321');
    await press('Submit for checking');
    expect(mockRequest.mock.calls.at(-1)![1]).toMatchObject({
      method: 'PUT',
      body: { kind: 'coa', submit: true, evidence_file_id: id(9) },
    });
    expect(screen.getByText('Document photo attached')).toBeTruthy();
  });

  it('shows the reason when the upload fails and sends nothing', async () => {
    mockRequest.mockResolvedValueOnce({ claims: [], required: ['coa'] });
    mockPick.mockResolvedValue({ uri: 'file:///c.jpg', width: 100, height: 100 });
    mockUpload.mockRejectedValue(new Error('x'));
    await show();
    await press('Add');
    await press('Choose a photo');
    expect(
      screen.getByText('The upload stopped. Check your connection and try again.'),
    ).toBeTruthy();
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });

  it('is not available while the switch is off, and reads nothing', async () => {
    mockOn = false;
    await show();
    expect(screen.getByText('Not available yet')).toBeTruthy();
    expect(mockRequest).not.toHaveBeenCalled();
  });

  it('offline with nothing loaded, only the page speaks: the strip about saved work stays away', async () => {
    mockOffline = true;
    mockRequest.mockRejectedValue(new Error('offline'));
    await show();
    expect(screen.getByText('You are offline. Connect and try again.')).toBeTruthy();
    expect(mockClaimBanner).toHaveBeenCalled();
    mockOffline = false;
  });
});
