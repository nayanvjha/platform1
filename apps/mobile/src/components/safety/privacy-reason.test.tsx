import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type * as FeaturesModule from '@/lib/features';
import { Modal } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { BlockReportSheet } from './BlockReportSheet';

// PT-10 (FR-2): "Shows my home or my details" is offered, before "Something else", only while
// mvx_moderation_v2 is on; off, the sheet keeps the six A-22 reasons.

const mockFlags: { on: boolean } = { on: false };
jest.mock('@/lib/features', () => {
  const actual = jest.requireActual<typeof FeaturesModule>('@/lib/features');
  return {
    ...actual,
    useFeatures: () => (mockFlags.on ? { mvx_moderation_v2: { state: 'on' } } : {}),
  };
});
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn() },
}));

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

function open() {
  const onReport = jest.fn((..._args: unknown[]) => Promise.resolve('ok' as const));
  render(
    <SafeAreaProvider initialMetrics={metrics}>
      <BlockReportSheet
        visible
        target={{ kind: 'portfolio_project', first: 'Meera', title: 'Hall' } as never}
        onClose={jest.fn()}
        onReport={onReport}
        onBlock={jest.fn(() => Promise.resolve('ok' as const))}
      />
    </SafeAreaProvider>,
  );
  return onReport;
}

const labels = () =>
  screen
    .getAllByRole('radio')
    .map((r) => (r.props as { accessibilityLabel?: string }).accessibilityLabel);

describe('privacy report reason (PT-10)', () => {
  it('opens with the quick slide, not the slower system one (300 ms)', () => {
    open();
    expect(screen.UNSAFE_getAllByType(Modal)[0]!.props).toMatchObject({ animationType: 'none' });
  });

  it('is not offered while the switch is off', () => {
    mockFlags.on = false;
    open();
    expect(labels()).not.toContain('Shows my home or my details');
    expect(labels()).toHaveLength(6);
  });

  it('is offered before "Something else" while on, and is sent as privacy', async () => {
    mockFlags.on = true;
    const onReport = open();
    expect(labels().slice(-2)).toEqual(['Shows my home or my details', 'Something else']);
    fireEvent.press(screen.getByRole('radio', { name: 'Shows my home or my details' }));
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Send report' }));
      await Promise.resolve();
    });
    expect(onReport.mock.calls[0]?.[0]).toBe('privacy');
  });
});
