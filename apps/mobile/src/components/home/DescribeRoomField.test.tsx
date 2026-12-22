import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import type * as FeaturesModule from '@/lib/features';
import { DescribeRoomField, DESCRIBE_COPY, describeHref } from './DescribeRoomField';

const on = { state: 'on' as const, missing: [] };
const mock: { features: object; offline: boolean } = { features: {}, offline: false };
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<typeof FeaturesModule>('@/lib/features'),
  useFeatures: () => mock.features,
  currentFeatures: () => mock.features,
}));
jest.mock('../States', () => ({ useOffline: () => mock.offline }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

const ALL = { mvx_home_next_step: on, ai_workspace: on, mvx_ai_designer_entry: on };

beforeEach(() => {
  mock.features = ALL;
  mock.offline = false;
  jest.clearAllMocks();
});

describe('Home "Describe the room you want" (UX-04 FR-4, FR-7)', () => {
  it('hands the sentence to the guided Tatva AI flow as ?brief= and calls nothing else', () => {
    render(<DescribeRoomField />);
    const go = screen.getByTestId('home-describe-go');
    expect(go.props.accessibilityState).toMatchObject({ disabled: true });
    fireEvent.changeText(screen.getByTestId('home-describe-input'), ' calm bedroom & warm wood ');
    fireEvent.press(screen.getByTestId('home-describe-go'));
    expect(router.push).toHaveBeenCalledWith(
      '/ai/designer?brief=calm%20bedroom%20%26%20warm%20wood',
    );
    expect(router.push).toHaveBeenCalledTimes(1);
  });

  it('is labelled for TalkBack and says the model waits for Go', () => {
    render(<DescribeRoomField />);
    expect(screen.getByLabelText(DESCRIBE_COPY.label)).toBeTruthy();
    expect(screen.getByText(DESCRIBE_COPY.helper)).toBeTruthy();
    expect(screen.getByRole('button', { name: DESCRIBE_COPY.go })).toBeTruthy();
  });

  it('offline it stays, with the field and the action disabled and the reason shown once', () => {
    mock.offline = true;
    render(<DescribeRoomField />);
    const input = screen.getByTestId('home-describe-input');
    expect(input.props.editable).toBe(false);
    expect(input.props.accessibilityState).toMatchObject({ disabled: true });
    expect(input.props.accessibilityHint).toBe(DESCRIBE_COPY.offline);
    const go = screen.getByTestId('home-describe-go');
    expect(go.props.accessibilityState).toMatchObject({ disabled: true });
    expect(go.props.accessibilityHint).toBe(DESCRIBE_COPY.offline);
    fireEvent.press(go);
    expect(router.push).not.toHaveBeenCalled();
    expect(screen.getAllByText(DESCRIBE_COPY.offline)).toHaveLength(1);
    expect(screen.queryByText(DESCRIBE_COPY.helper)).toBeNull();
  });

  it('is absent, never greyed, when the guided flow or the Home switch is off', () => {
    for (const off of ['mvx_home_next_step', 'ai_workspace', 'mvx_ai_designer_entry']) {
      mock.features = { ...ALL, [off]: { state: 'off', missing: [] } };
      const { unmount } = render(<DescribeRoomField />);
      expect(screen.queryByTestId('home-describe')).toBeNull();
      unmount();
    }
  });

  it('builds the route with the sentence encoded', () => {
    expect(describeHref(' a/b ')).toBe('/ai/designer?brief=a%2Fb');
  });
});
