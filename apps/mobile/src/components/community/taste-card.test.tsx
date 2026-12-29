import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { tasteApi } from '@/lib/taste';
import { TasteCard } from './TasteCard';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('@/lib/taste', () => ({ tasteApi: { mark: jest.fn(() => Promise.resolve()) } }));
beforeEach(() => jest.clearAllMocks());

/** PT-01 FR-7: one line in Ideas for a member who skipped the step. */
it('is one line that opens the step, and showing it starts the week', () => {
  render(<TasteCard show />);
  expect(tasteApi.mark).toHaveBeenCalledWith({ card_shown: true });
  expect(screen.getAllByRole('button')).toHaveLength(2);
  fireEvent.press(screen.getByRole('button', { name: 'Tell us your taste' }));
  expect(router.push).toHaveBeenCalledWith('/account/taste-step');
  expect(screen.queryByTestId('taste-card')).toBeNull();
});

it('the cross puts it away for good', () => {
  render(<TasteCard show />);
  fireEvent.press(screen.getByRole('button', { name: 'Do not show again' }));
  expect(tasteApi.mark).toHaveBeenCalledWith({ dismiss_card: true });
  expect(screen.queryByTestId('taste-card')).toBeNull();
});
