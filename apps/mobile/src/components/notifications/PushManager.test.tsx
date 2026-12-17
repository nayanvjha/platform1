import { act, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { offerPushPrompt, type A08Trigger } from '@/lib/push';
import { A08 } from './copy';
import { PushManager } from './PushManager';

/** What the notification question says depends on what the person has just done. */
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({ state: { kind: 'signed_out' }, setMe: jest.fn() }),
}));
jest.mock('../Overlays', () => ({
  ...jest.requireActual<object>('../Overlays'),
  useToast: () => jest.fn(),
}));
jest.mock('@/lib/push', () => ({
  ...jest.requireActual<object>('@/lib/push'),
  installHandler: jest.fn(),
  setupChannels: () => Promise.resolve(),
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
