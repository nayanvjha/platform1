import { render } from '@testing-library/react-native';
import ProfessionalsRoute from '@/app/professionals';

const mockRedirect = jest.fn((_p: { href: unknown }) => null);
let mockParams: Record<string, unknown> = {};
jest.mock('expo-router', () => ({
  Redirect: (p: { href: unknown }) => mockRedirect(p),
  useLocalSearchParams: () => mockParams,
}));

it("the website's list address opens where professionals are found, with the trade kept", () => {
  render(<ProfessionalsRoute />);
  expect(mockRedirect).toHaveBeenLastCalledWith({ href: { pathname: '/', params: {} } });
  mockParams = { category: 'carpenter' };
  render(<ProfessionalsRoute />);
  expect(mockRedirect).toHaveBeenLastCalledWith({
    href: { pathname: '/', params: { category: 'carpenter' } },
  });
});
