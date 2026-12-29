import { fireEvent, render, screen } from '@testing-library/react-native';
import { MeanwhileRows } from './MeanwhileRows';

const mockPush = jest.fn<void, unknown[]>();
jest.mock('expo-router', () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }));
let mockOn: string[] = [];
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<object>('@/lib/features'),
  useFeatures: () => ({}),
  featureOn: (_f: unknown, id: string) => mockOn.includes(id),
}));

it('offers what works before the profile is done', () => {
  mockOn = ['inspiration_feed', 'collections', 'plan_app_viewer'];
  render(<MeanwhileRows />);
  fireEvent.press(screen.getByRole('button', { name: /^Ideas/ }));
  expect(mockPush).toHaveBeenLastCalledWith('/canvas');
  fireEvent.press(screen.getByRole('button', { name: /^Home plans/ }));
  expect(mockPush).toHaveBeenLastCalledWith('/plans');
  expect(screen.getByRole('button', { name: /^Moodboards/ })).toBeTruthy();
});

it('offers nothing that is switched off', () => {
  mockOn = ['inspiration_feed'];
  render(<MeanwhileRows />);
  expect(screen.queryByRole('button', { name: /^Home plans/ })).toBeNull();
  screen.unmount();
  mockOn = [];
  render(<MeanwhileRows />);
  expect(screen.queryByTestId('home-meanwhile')).toBeNull();
});
