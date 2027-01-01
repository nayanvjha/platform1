import { act, render, screen } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { offerPushPrompt, type A08Trigger } from '@/lib/push';
import { A08 } from './copy';
import { PushManager } from './PushManager';

/** What the notification question says depends on what the person has just done. */
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
let mockState: object = { kind: 'signed_out' };
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ state: mockState, setMe: jest.fn() }),
}));
jest.mock('../Overlays', () => ({
  ...jest.requireActual<object>('../Overlays'),
  useToast: () => jest.fn(),
}));
jest.mock('@/lib/push', () => ({
  ...jest.requireActual<object>('@/lib/push'),
  installHandler: jest.fn(),
  setupChannels: () => Promise.resolve(),
  registerDevice: () => Promise.resolve(),
  permission: () => Promise.resolve({ status: 'undetermined', canAskAgain: true }),
  a08Memory: () => Promise.resolve({ shown: 0, lastNotNow: null }),
  shouldOfferA08: () => true,
}));

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
async function offered(trigger: A08Trigger) {
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <PushManager />
    </SafeAreaProvider>,
  );
  await act(async () => {
    offerPushPrompt('professional', trigger);
    await new Promise((r) => setTimeout(r, 0));
  });
}

describe('the question about notifications, to a professional', () => {
  it('speaks of the documents only right after they were sent', async () => {
    await offered('verification_submitted');
    expect(screen.getByText(A08.checkingTitle)).toBeTruthy();
    expect(screen.getByText(A08.checkingReason)).toBeTruthy();
  });

  it.each(['first_enquiry_opened', 'a19'] as const)(
    'after %s it speaks of homeowners: nothing is being checked',
    async (trigger) => {
      await offered(trigger);
      expect(screen.getByText(A08.title.professional)).toBeTruthy();
      expect(screen.queryByText(A08.checkingTitle)).toBeNull();
      expect(screen.queryByText(A08.checkingReason)).toBeNull();
      for (const r of A08.reasons.professional) expect(screen.getByText(r)).toBeTruthy();
    },
  );
});

describe('a tapped alert about a Job', () => {
  it('opens the Job under the stage, so Back does not land on whatever was open before', async () => {
    mockState = {
      kind: 'signed_in',
      me: { id: 'u1', status: 'active', active_role: 'professional', roles: ['professional'] },
    };
    const job = '00000000-0000-4000-8000-0000000000b1';
    render(
      <SafeAreaProvider initialMetrics={metrics}>
        <PushManager />
      </SafeAreaProvider>,
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    const tap = jest
      .mocked(Notifications.addNotificationResponseReceivedListener)
      .mock.calls.at(-1)![0];
    act(() =>
      tap({
        notification: {
          date: Date.now(),
          request: {
            content: {
              data: {
                v: 1,
                link: `/record/${job}/milestones/00000000-0000-4000-8000-0000000000c1`,
              },
            },
          },
        },
      } as unknown as Notifications.NotificationResponse),
    );
    expect(jest.mocked(router.push).mock.calls.map(([p]) => p)).toEqual([
      `/record/${job}?from=alert`,
      `/record/${job}/milestones/00000000-0000-4000-8000-0000000000c1`,
    ]);
    mockState = { kind: 'signed_out' };
  });
});
