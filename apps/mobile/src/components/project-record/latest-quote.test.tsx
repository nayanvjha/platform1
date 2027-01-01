import { render, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { projectRecordApi } from '@/lib/project-record';
import { LatestQuote } from './LatestQuote';

jest.mock('expo-router', () => ({
  router: { replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
}));

const J = '00000000-0000-4000-8000-0000000000b1';
const metrics = {
  frame: { x: 0, y: 0, width: 360, height: 800 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
type Job = Awaited<ReturnType<typeof projectRecordApi.get>>;

describe('a notice about a quote (INT-08)', () => {
  const open = () =>
    render(
      <SafeAreaProvider initialMetrics={metrics}>
        <LatestQuote id={J} />
      </SafeAreaProvider>,
    );
  beforeEach(() => jest.mocked(router.replace).mockClear());

  it.each([
    ['the newest quote', { version: 3 }, `/record/${J}/estimate/3`],
    ['the Job, when it has no quote', null, `/record/${J}`],
  ])('opens %s', async (_n, current_estimate, to) => {
    jest.spyOn(projectRecordApi, 'get').mockResolvedValue({ current_estimate } as Job);
    open();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(to));
    expect(router.replace).toHaveBeenCalledTimes(1);
  });

  it('opens the Job when it cannot be read', async () => {
    jest.spyOn(projectRecordApi, 'get').mockRejectedValue(new Error('offline'));
    open();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith(`/record/${J}`));
  });
});
