import { screen } from '@testing-library/react-native';
import type * as ApiModule from '@/lib/api';
import { flush, wrap } from '../project-record/testing';
import { LikedBecause } from './LikedBecause';

/** UX-06 FR-7: the member's own notes on a project's brief. TEST FIXTURES only. */
const mockRequest = jest.fn<Promise<unknown>, [string]>();
jest.mock('@/lib/api', () => {
  const actual = jest.requireActual<typeof ApiModule>('@/lib/api');
  return { ...actual, api: { request: (path: string) => mockRequest(path) } };
});
let mockJourney = true;
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<object>('@/lib/features'),
  useFeatures: () => ({}),
  featureOn: (_f: unknown, id: string) => id === 'smc_journey' && mockJourney,
}));

const note = (id: string, text: string) => ({ item_id: id, board_id: 'b', note: text });
beforeEach(() => {
  mockJourney = true;
  mockRequest.mockReset();
});

it('shows every note as it was written', async () => {
  const long = `Warm light ${'x'.repeat(260)}`;
  mockRequest.mockResolvedValue({ notes: [note('1', long), note('2', 'The arch')] });
  wrap(<LikedBecause projectId="p1" />);
  await flush();
  expect(mockRequest).toHaveBeenCalledWith('/home-projects/p1/saved-notes');
  expect(screen.getByText('From your saves')).toBeTruthy();
  expect(screen.getByText(`Liked because: ${long}`)).toBeTruthy();
  expect(screen.getByText('Liked because: The arch')).toBeTruthy();
});

it('draws nothing without notes or when they cannot be read', async () => {
  mockRequest.mockResolvedValueOnce({ notes: [] }).mockRejectedValueOnce(new Error('down'));
  wrap(<LikedBecause projectId="p1" />);
  await flush();
  expect(screen.queryByTestId('liked-because')).toBeNull();
  screen.unmount();
  wrap(<LikedBecause projectId="p2" />);
  await flush();
  expect(screen.queryByTestId('liked-because')).toBeNull();
});

it('asks for nothing with smc_journey off', async () => {
  mockJourney = false;
  wrap(<LikedBecause projectId="p1" />);
  await flush();
  expect(mockRequest).not.toHaveBeenCalled();
  expect(screen.queryByTestId('liked-because')).toBeNull();
});
