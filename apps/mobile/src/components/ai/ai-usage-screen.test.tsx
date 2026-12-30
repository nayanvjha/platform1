import type { WorkspaceRun } from '@tatva/contracts';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StageIndicator } from '@/components/ai-workspace/StageIndicator';
import { AiUsageScreen } from './AiUsageScreen';

// AI-10 on the phone. Every value here is a TEST FIXTURE.
let mockAnswers: Record<string, unknown> = {};
jest.mock('@/lib/api', () => {
  const real = jest.requireActual<{ api: object }>('@/lib/api');
  return {
    ...real,
    api: {
      ...real.api,
      request: (path: string) =>
        path in mockAnswers
          ? Promise.resolve(mockAnswers[path])
          : Promise.reject(new Error('offline')),
    },
  };
});
jest.mock('@/lib/offline-cache', () => ({
  readCache: () => Promise.resolve(null),
  writeCache: jest.fn(),
}));

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const wrap = (node: ReactNode) =>
  render(<SafeAreaProvider initialMetrics={metrics}>{node}</SafeAreaProvider>);
const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
  });
};
const entry = {
  capability: 'room_redesign',
  limit: 10,
  used: 10,
  remaining: 0,
  warn_at: 2,
  window_ends_at: '2027-01-14T06:00:00.000Z',
  next_free_at: '2027-01-14T06:00:00.000Z',
};

describe('AI-10 AiUsageScreen', () => {
  beforeEach(() => {
    mockAnswers = {};
  });
  it('says what is used, when more frees up, and what each run used', async () => {
    mockAnswers = {
      '/ai/allowance': { capabilities: [entry] },
      '/ai/usage': {
        typical: [],
        runs: [
          {
            run_id: 'a',
            capability: 'room_redesign',
            at: entry.next_free_at,
            use: 'used',
            uses: 1,
          },
          {
            run_id: 'b',
            capability: 'room_edit',
            at: entry.next_free_at,
            use: 'returned',
            uses: 1,
          },
        ],
      },
    };
    wrap(<AiUsageScreen />);
    await flush();
    expect(
      screen.getByText(/You have used all 10 designs\. More free up on .*14 Jan/),
    ).toBeTruthy();
    expect(screen.getByText('See my saved designs')).toBeTruthy();
    expect(screen.getByText(/^Used 1 design\. /)).toBeTruthy();
    expect(screen.getByText(/^No edit was used\. /)).toBeTruthy();
  });
  it('offers a retry when nothing can be read', async () => {
    wrap(<AiUsageScreen />);
    await flush();
    expect(screen.getByText('Your allowance could not be loaded.')).toBeTruthy();
    mockAnswers = { '/ai/allowance': { capabilities: [] }, '/ai/usage': { typical: [], runs: [] } };
    fireEvent.press(screen.getByText('Try again'));
    await flush();
    expect(screen.getByText('Your designs will appear here.')).toBeTruthy();
    expect(screen.queryByText('Your allowance could not be loaded.')).toBeNull();
  });
});

describe('AI-10 progress', () => {
  const run = {
    run_id: 'r1',
    status: 'running',
    stage: 'preparing_brief',
    concept: null,
    of: null,
    concepts: [],
    use_returned: false,
  } as unknown as WorkspaceRun;
  it('shows a plain stage, the usual time and a Cancel that asks once', async () => {
    const onCancel = jest.fn(() => Promise.resolve(true));
    wrap(<StageIndicator run={run} progress={{ typicalSeconds: 25, onCancel }} />);
    expect(screen.getByText('Reading your choices')).toBeTruthy();
    expect(screen.getByText('Usually about 25 seconds.')).toBeTruthy();
    fireEvent.press(screen.getByTestId('ws-stage-cancel'));
    await flush();
    fireEvent.press(screen.getByTestId('ws-stage-cancel'));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Stopping')).toBeTruthy();
  });
  it('has one mark for each concept its line counts, else one for each stage', () => {
    const marks = () => screen.getByTestId('ws-stage-marks', { includeHiddenElements: true });
    const four = { ...run, stage: 'generating', concept: 2, of: 4 } as WorkspaceRun;
    const view = wrap(<StageIndicator run={four} />);
    expect(marks().children).toHaveLength(4);
    view.unmount();
    wrap(<StageIndicator run={{ ...four, concept: null, of: 1 }} />);
    expect(marks().children).toHaveLength(3);
  });
  it('has no Cancel while saving, and nothing new without the switch', () => {
    const saving = { ...run, stage: 'saving' } as WorkspaceRun;
    const view = wrap(
      <StageIndicator run={saving} progress={{ typicalSeconds: 25, onCancel: jest.fn() }} />,
    );
    expect(screen.queryByTestId('ws-stage-cancel')).toBeNull();
    view.unmount();
    wrap(<StageIndicator run={run} />);
    expect(screen.queryByTestId('ws-stage-cancel')).toBeNull();
    expect(screen.queryByTestId('ws-stage-typical')).toBeNull();
  });
});
