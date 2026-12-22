import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Animated } from 'react-native';
import {
  DeniedPanel,
  EmptyPanel,
  ErrorPanel,
  HonestyLabel,
  LoadingGrid,
  LoadingList,
  MAX_PLACEHOLDERS,
  OfflinePanel,
} from './StateKit';
import { resetLocale, setLocaleOverride } from '@/lib/i18n';

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

jest.mock('@/lib/error-events', () => ({ trackErrorShown: jest.fn() }));
describe('loading placeholders (UX-03 FR-6)', () => {
  it('show nothing before 150 ms and the tiles after, capped at 8', () => {
    render(<LoadingGrid count={20} />);
    expect(screen.queryByTestId('loading-grid')).toBeNull();
    act(() => {
      jest.advanceTimersByTime(140);
    });
    expect(screen.queryByTestId('loading-grid')).toBeNull();
    act(() => {
      jest.advanceTimersByTime(20);
    });
    const grid = screen.getByTestId('loading-grid', { includeHiddenElements: true });
    expect(grid.children).toHaveLength(MAX_PLACEHOLDERS);
  });

  it('is one busy region labelled Loading, for lists too', () => {
    render(<LoadingList rows={3} />);
    expect(screen.getByLabelText('Loading')).toBeTruthy();
    act(() => {
      jest.advanceTimersByTime(200);
    });
    expect(
      screen.getByTestId('loading-list', { includeHiddenElements: true }).children,
    ).toHaveLength(3);
  });

  it('is static under reduced motion: the shimmer loop is stopped once the setting answers', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    const stops: jest.Mock[] = [];
    const real = Animated.loop.bind(Animated);
    jest.spyOn(Animated, 'loop').mockImplementation((anim, cfg) => {
      const l = real(anim, cfg);
      const stop = jest.fn(l.stop.bind(l));
      l.stop = stop;
      stops.push(stop);
      return l;
    });
    render(<LoadingGrid />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(stops.length).toBeGreaterThan(0);
    expect(stops[stops.length - 1]).toHaveBeenCalled();
  });
});

describe('panels', () => {
  it('EmptyPanel shows the title, a line and at most three actions', () => {
    const press = jest.fn();
    render(
      <EmptyPanel
        line="Add a photo to begin."
        actions={[1, 2, 3, 4].map((n) => ({ label: `Action ${n}`, onPress: press }))}
      />,
    );
    expect(screen.getByRole('header', { name: 'Nothing here yet' })).toBeTruthy();
    expect(screen.getByText('Add a photo to begin.')).toBeTruthy();
    expect(screen.getByText('Action 3')).toBeTruthy();
    expect(screen.queryByText('Action 4')).toBeNull();
    fireEvent.press(screen.getByText('Action 1'));
    expect(press).toHaveBeenCalledTimes(1);
  });

  it('ErrorPanel says the work is safe, offers Retry, and shows Not charged when asked', () => {
    const retry = jest.fn();
    // Moving TalkBack focus needs a native node; it is checked on the phone (WALK.md step 4).
    render(<ErrorPanel onRetry={retry} notCharged />);
    expect(screen.getByRole('header', { name: 'Could not load this' })).toBeTruthy();
    expect(screen.getByText('Your work is safe. Not charged.')).toBeTruthy();
    fireEvent.press(screen.getByText('Retry'));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it('ErrorPanel keeps the last good content while a retry runs and shows no code', () => {
    const { toJSON } = render(
      <ErrorPanel onRetry={() => {}} retrying>
        <EmptyPanel title="Kept content" />
      </ErrorPanel>,
    );
    expect(screen.getByText('Kept content')).toBeTruthy();
    expect(JSON.stringify(toJSON())).not.toMatch(/Code:/);
  });

  it('OfflinePanel names the last sync time', () => {
    render(<OfflinePanel lastSync={new Date(2026, 11, 19, 9, 5)} />);
    expect(
      screen.getByText(
        /You are offline\. Showing what was saved on this phone\. Last synced 09:05/,
      ),
    ).toBeTruthy();
  });

  it('DeniedPanel always offers Back and asks only where a request is possible', () => {
    const back = jest.fn();
    const ask = jest.fn();
    const { rerender } = render(<DeniedPanel onBack={back} />);
    expect(screen.queryByText('Request access')).toBeNull();
    fireEvent.press(screen.getByText('Back'));
    expect(back).toHaveBeenCalledTimes(1);
    rerender(<DeniedPanel onBack={back} onRequestAccess={ask} />);
    fireEvent.press(screen.getByText('Request access'));
    expect(ask).toHaveBeenCalledTimes(1);
  });
});

describe('HonestyLabel', () => {
  it('shows icon-led text from the shared catalogue and reads the hint aloud', () => {
    render(<HonestyLabel kind="ai_concept" />);
    expect(screen.getByText('Tatva AI concept, not measured')).toBeTruthy();
    expect(screen.getByLabelText(/Tatva AI concept, not measured\. /)).toBeTruthy();
  });
});

describe('ErrorPanel analytics', () => {
  it('sends one error_shown when it appears', () => {
    const { trackErrorShown } = jest.requireMock<{ trackErrorShown: jest.Mock }>(
      '@/lib/error-events',
    );
    trackErrorShown.mockClear();
    render(<ErrorPanel onRetry={() => undefined} />);
    expect(trackErrorShown).toHaveBeenCalledTimes(1);
    expect(trackErrorShown).toHaveBeenCalledWith('inline', true, undefined);
  });
});

// UX-09: the kit's words follow the chosen language; Hindi is a draft shown only on choice.
describe('states kit in Hindi (UX-09)', () => {
  afterEach(async () => {
    await setLocaleOverride(null);
    resetLocale();
  });

  it('English by default, Hindi after the person picks it', async () => {
    const { unmount } = render(<ErrorPanel onRetry={() => {}} />);
    expect(screen.getByText('Could not load this')).toBeTruthy();
    unmount();
    await setLocaleOverride('hi');
    render(<ErrorPanel onRetry={() => {}} />);
    expect(screen.getByText('यह लोड नहीं हो सका')).toBeTruthy();
    expect(screen.getByText('आपका काम सुरक्षित है।')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'फिर से कोशिश करें' })).toBeTruthy();
  });

  it('Denied, Offline and the honest labels read their Hindi draft', async () => {
    await setLocaleOverride('hi');
    render(
      <>
        <DeniedPanel onBack={() => {}} onRequestAccess={() => {}} requested />
        <OfflinePanel lastSync={new Date(2026, 11, 19, 14, 5)} />
        <HonestyLabel kind="verified" testID="hi-verified" />
      </>,
    );
    expect(screen.getByText('आपके पास इस प्रोजेक्ट का एक्सेस नहीं है')).toBeTruthy();
    expect(screen.getByText('माँग भेज दी गई। मालिक को बता दिया गया है।')).toBeTruthy();
    expect(screen.getByText(/आख़िरी सिंक 14:05।/)).toBeTruthy();
    expect(String(screen.getByTestId('hi-verified').props.accessibilityLabel)).toContain(
      'गारंटी नहीं',
    );
  });
});
