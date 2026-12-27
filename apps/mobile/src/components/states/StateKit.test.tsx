import { HONESTY_LABELS } from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { AccessibilityInfo, Animated } from 'react-native';
import {
  Banner,
  DeniedPanel,
  EmptyPanel,
  ErrorPanel,
  ErrorState,
  HonestyLabel,
  LoadingGrid,
  LoadingList,
  MAX_PLACEHOLDERS,
  OfflinePanel,
} from './StateKit';
import { resetLocale, setLocaleOverride } from '@/lib/i18n';
import { hitArea } from '../canvas/test-utils';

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

describe('every button of the panels (UX-03 AC-8)', () => {
  const noop = () => undefined;
  const actions = ['Add a photo', 'Start from a sample', 'Open Ideas'].map((label) => ({
    label,
    onPress: noop,
  }));
  it.each([
    ['EmptyPanel, three actions', <EmptyPanel key="e" actions={actions} />, 3],
    [
      'EmptyPanel, a disabled action with its reason',
      <EmptyPanel
        key="d"
        actions={[{ label: 'Upload', onPress: noop, disabled: true, reason: 'You are offline' }]}
      />,
      1,
    ],
    ['ErrorPanel', <ErrorPanel key="r" onRetry={noop} />, 1],
    ['ErrorPanel while retrying', <ErrorPanel key="t" onRetry={noop} retrying />, 1],
    ['OfflinePanel, which has no button', <OfflinePanel key="o" />, 0],
    ['DeniedPanel, Back only', <DeniedPanel key="b" onBack={noop} />, 1],
    ['DeniedPanel, ask and Back', <DeniedPanel key="a" onBack={noop} onRequestAccess={noop} />, 2],
    [
      'DeniedPanel, already asked',
      <DeniedPanel key="q" onBack={noop} onRequestAccess={noop} requested />,
      2,
    ],
  ])('%s: each has a spoken name and a 48 dp height', (_, panel, count) => {
    render(panel);
    const buttons = screen.queryAllByRole('button');
    expect(buttons).toHaveLength(count);
    for (const b of buttons) {
      expect(b).toHaveAccessibleName(/\S/);
      // The panel stretches its buttons across the screen, so only the height can be too small.
      expect(hitArea(b).h).toBeGreaterThanOrEqual(48);
    }
  });
});

describe('what TalkBack is told (UX-03 AC-8)', () => {
  it('LoadingGrid is one busy region named Loading, with its tiles hidden from the reader', () => {
    render(<LoadingGrid />);
    act(() => {
      jest.advanceTimersByTime(200);
    });
    const region = screen.getByLabelText('Loading');
    expect(region.props.accessibilityState).toEqual({ busy: true });
    // Drawn, but not reachable by a reader.
    expect(screen.getByTestId('loading-grid', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByTestId('loading-grid')).toBeNull();
    // Both platforms' ways of hiding sit on the wrapper around the tiles.
    const hider = region.find(
      (n) => typeof n.type === 'string' && n.props.accessibilityElementsHidden === true,
    );
    expect(hider.props.importantForAccessibility).toBe('no-hide-descendants');
    expect(within(hider).getByTestId('loading-grid', { includeHiddenElements: true })).toBeTruthy();
  });

  it('OfflinePanel is a polite live region that holds its own words', () => {
    render(<OfflinePanel />);
    const live = screen
      .getByTestId('offline-panel')
      .find((n) => typeof n.type === 'string' && n.props.accessibilityLiveRegion === 'polite');
    expect(
      within(live).getByText('You are offline. Showing what was saved on this phone.', {
        exact: false,
      }),
    ).toBeTruthy();
  });

  it('a disabled action is announced as disabled and speaks its reason', () => {
    const press = jest.fn();
    render(
      <EmptyPanel
        actions={[{ label: 'Upload', onPress: press, disabled: true, reason: 'You are offline' }]}
      />,
    );
    const button = screen.getByRole('button', { name: 'Upload' });
    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
    expect(button.props.accessibilityHint).toBe('You are offline');
    expect(screen.getByText('You are offline')).toBeTruthy();
    fireEvent.press(button);
    expect(press).not.toHaveBeenCalled();
  });

  // The native handle is stood in for; that TalkBack really moves is checked on the phone.
  it('ErrorPanel asks for reader focus on its title when it appears', () => {
    const handle = jest.fn((_: unknown) => 42);
    // The module object itself: an `import * as` copy would not be the one the kit reads.
    const rn = jest.requireActual<object>('react-native');
    const original = Object.getOwnPropertyDescriptor(rn, 'findNodeHandle')!;
    Object.defineProperty(rn, 'findNodeHandle', { configurable: true, get: () => handle });
    const focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus').mockImplementation();
    render(<ErrorPanel onRetry={() => undefined} />);
    Object.defineProperty(rn, 'findNodeHandle', original);
    expect(focus.mock.calls).toEqual([[42]]);
    expect(handle).toHaveBeenCalledTimes(1);
    const target = handle.mock.calls[0]![0] as { props: Record<string, unknown> };
    expect(target.props).toMatchObject({
      accessible: true,
      accessibilityRole: 'header',
      accessibilityLabel: 'Could not load this',
    });
  });

  it.each(['region', 'page'] as const)(
    'the re-exported ErrorState (%s): Try again reaches 48 dp',
    (variant) => {
      render(<ErrorState variant={variant} title="T" message="M" onRetry={() => undefined} />);
      expect(hitArea(screen.getByRole('button', { name: 'Try again' })).h).toBeGreaterThanOrEqual(
        48,
      );
    },
  );

  it('the re-exported Banner: Dismiss reaches 48 by 48 with its hit slop', () => {
    render(<Banner tone="info" title="T" onDismiss={() => undefined} />);
    const dismiss = screen.getByRole('button', { name: 'Dismiss' });
    expect(dismiss.props.hitSlop).toBeGreaterThan(0);
    const area = hitArea(dismiss);
    expect(area.w).toBeGreaterThanOrEqual(48);
    expect(area.h).toBeGreaterThanOrEqual(48);
  });
});

describe('HonestyLabel', () => {
  it('shows icon-led text from the shared catalogue and reads the hint aloud', () => {
    render(<HonestyLabel kind="ai_concept" />);
    expect(screen.getByText('Tatva AI concept, not measured')).toBeTruthy();
    expect(screen.getByLabelText(/Tatva AI concept, not measured\. /)).toBeTruthy();
  });

  it('a dated line replaces the visible words only: icon, hint and one full stop stay', () => {
    const line = 'Tatva AI concept, not measured. Not to scale. 19 Dec 2026';
    const { hint } = HONESTY_LABELS.ai_concept;
    render(<HonestyLabel kind="ai_concept" line={`${line}.`} />);
    const label = screen.getByTestId('honesty-label');
    expect(label).toHaveTextContent(`${line}.`);
    expect(label.props.accessibilityLabel).toBe(`${line}. ${hint}`);
    expect(label.findByType(Icon).props.name).toBe(HONESTY_LABELS.ai_concept.icon);
  });

  it('inside a parent that says the words, it is not a second reading stop', () => {
    render(<HonestyLabel kind="ai_concept" grouped />);
    const label = screen.getByTestId('honesty-label');
    expect(label.props.accessible).toBe(false);
    expect(label.props.accessibilityLabel).toBeUndefined();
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
