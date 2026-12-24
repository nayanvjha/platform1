import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { professionalOnly } from '@/components/pro/professionalOnly';

const mockRequest = jest.fn();
jest.mock('@/lib/api', () => ({
  ...jest.requireActual<object>('@/lib/api'),
  api: { request: (...a: unknown[]) => mockRequest(...a) as unknown },
}));
let mockRole = 'homeowner';
jest.mock('@/lib/auth', () => ({
  useAuth: () => ({
    state: { kind: 'signed_in', me: { active_role: mockRole } },
    setMe: (me: { active_role: string }) => (mockRole = me.active_role),
  }),
}));

const metrics = {
  frame: { x: 0, y: 0, width: 360, height: 800 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};
const Page = () => <Text>the leads</Text>;
const show = (on: boolean) => {
  const Gate = professionalOnly('Leads', () => on, Page);
  return render(
    <SafeAreaProvider initialMetrics={metrics}>
      <Gate />
    </SafeAreaProvider>,
  );
};

// Fault 110: these pages blamed the connection when opened while using Tatva as a homeowner.
describe('a professional page opened as a homeowner', () => {
  beforeEach(() => {
    mockRole = 'homeowner';
    mockRequest.mockReset();
  });

  it('offers the switch, and shows the page after it', async () => {
    mockRequest.mockResolvedValue({ active_role: 'professional' });
    show(true);
    expect(screen.queryByText('the leads')).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'Switch to professional' }));
    await waitFor(() => expect(screen.getByText('the leads')).toBeTruthy());
    expect(mockRequest).toHaveBeenCalledWith(
      '/me/active-role',
      expect.objectContaining({ body: { role: 'professional' } }),
    );
  });

  it('stays, with the reason, when the switch fails', async () => {
    mockRequest.mockRejectedValue(new Error('no network'));
    show(true);
    fireEvent.press(screen.getByRole('button', { name: 'Switch to professional' }));
    await waitFor(() =>
      expect(screen.getByText("We couldn't switch roles. Try again.")).toBeTruthy(),
    );
  });

  it('a professional, or a page that is not open yet, sees the page itself', () => {
    show(false);
    expect(screen.getByText('the leads')).toBeTruthy();
    mockRole = 'professional';
    show(true);
    expect(screen.queryByText('Switch to professional')).toBeNull();
  });
});
