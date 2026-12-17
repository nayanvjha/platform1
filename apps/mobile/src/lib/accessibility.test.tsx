import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { DEFAULT_ACCESSIBILITY_PREFS as D, type AccessibilityPrefs } from '@tatva/contracts';
import * as Haptics from 'expo-haptics';
import * as SecureStore from 'expo-secure-store';
import {
  AccessibilityInfo,
  PixelRatio,
  type StyleProp,
  StyleSheet,
  Text as RNText,
  type TextStyle,
} from 'react-native';
import { AccessibilityScreen } from '@/components/accessibility/AccessibilityScreen';
import { Avatar } from '@/components/Display';
import { LabelChip } from '@/components/smc/SmcParts';
import { Text } from '@/components/Text';
import type * as ApiModule from '@/lib/api';
import { ApiError, NetworkError } from '@/lib/api';
import { baseMe, show } from '@/lib/testing/fixtures';
import { color, typography } from '@/theme';
import { AccessibilitySync, useAccessibilityPrefs } from './accessibility';
import { ACCESSIBILITY_KEY, currentAccessibility, setAccessibility } from './accessibility-store';
import { resetFeatures } from './features';
import { tapHaptic } from './haptics';
import { useReducedMotion } from './use-reduced-motion';

/**
 * SMC-29 on the phone (S-26). A fixture screen stands for the Studio, moodboard and community
 * screens: it must redraw for each setting, and must look exactly as before when nothing is chosen.
 */
const PATH = '/me/accessibility-preferences';
type RequestOpts = { method?: string; body?: unknown };
const mockRequest = jest.fn<Promise<unknown>, [string, RequestOpts?]>();
jest.mock('@/lib/api', () => ({
  ...jest.requireActual<typeof ApiModule>('@/lib/api'),
  api: { request: (path: string, opts?: RequestOpts) => mockRequest(path, opts) },
}));
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true } }));
const mockAuth = { state: { kind: 'signed_in', me: baseMe } as unknown };
jest.mock('@/lib/auth', () => ({ useAuth: () => mockAuth }));
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: 'light' },
}));

let server: { on: boolean; prefs: AccessibilityPrefs; fail: Error | null };
const puts = () => mockRequest.mock.calls.filter(([p, o]) => p === PATH && o?.method === 'PUT');
const flush = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));
const keep = (prefs: Partial<AccessibilityPrefs>, over = {}) =>
  act(() =>
    setAccessibility({ userId: baseMe.id, prefs: { ...D, ...prefs }, pending: false, ...over }),
  );

beforeEach(() => {
  server = { on: true, prefs: D, fail: null };
  mockAuth.state = { kind: 'signed_in', me: baseMe };
  resetFeatures();
  mockRequest.mockReset();
  mockRequest.mockImplementation((path, opts) => {
    if (path === '/app/features')
      return Promise.resolve({
        flags: {
          smc_accessibility_settings: { state: server.on ? 'on' : 'off', missing: [] },
        },
      });
    if (path !== PATH) return Promise.reject(new NetworkError('r', false));
    if (server.fail) return Promise.reject(server.fail);
    if (opts?.method === 'PUT') server.prefs = opts.body as AccessibilityPrefs;
    return Promise.resolve(server.prefs);
  });
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(1);
});
afterEach(() => {
  act(() => setAccessibility(null));
  jest.restoreAllMocks();
});

function Fixture() {
  const a = useAccessibilityPrefs();
  return (
    <>
      <Text testID="body">Teak sideboard</Text>
      <Text testID="quiet" variant="caption" tone="tertiary">
        Saved by you
      </Text>
      <LabelChip kind="tatva_ai" />
      <LabelChip kind="real_project" />
      <RNText testID="motion">{useReducedMotion() ? 'still' : 'moving'}</RNText>
      <RNText testID="all">{JSON.stringify(a)}</RNText>
    </>
  );
}
const styleOf = (id: string): TextStyle =>
  StyleSheet.flatten(screen.getByTestId(id).props.style as StyleProp<TextStyle>);
const all = () => JSON.parse(String(screen.getByTestId('all').props.children)) as object;

describe('SMC-29: each setting redraws an open screen', () => {
  it('changes nothing at all while nobody has chosen anything', async () => {
    render(<Fixture />);
    await flush();
    expect(styleOf('body')).toEqual({ ...typography.body, color: color.textPrimary });
    expect(styleOf('quiet')).toEqual({ ...typography.caption, color: color.textTertiary });
    expect(screen.getByTestId('motion')).toHaveTextContent('moving');
  });

  it('text size: one and two steps, never past 200 percent with the phone setting', async () => {
    render(<Fixture />);
    await flush();
    const size = typography.body.fontSize;
    keep({ text_step: 1 });
    expect(styleOf('body').fontSize).toBe(Math.round(size * 1.125));
    keep({ text_step: 2 });
    expect(styleOf('body').fontSize).toBe(Math.round(size * 1.25));
    expect(styleOf('body').lineHeight).toBe(Math.round(typography.body.lineHeight * 1.25));
    jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(2);
    keep({ text_step: 1 });
    expect(styleOf('body').fontSize).toBe(size);
    // Past the cap already (the largest phone sizes): never smaller than without the setting.
    jest.spyOn(PixelRatio, 'getFontScale').mockReturnValue(3);
    keep({ text_step: 2 });
    expect(styleOf('body').fontSize).toBe(size);
  });

  it('text size: initials drawn inside a circle keep their size', async () => {
    keep({ text_step: 2 });
    render(<Avatar name="Meera Khanna" />);
    await flush();
    const initials = screen.getByText('MK', { includeHiddenElements: true });
    expect(StyleSheet.flatten(initials.props.style as StyleProp<TextStyle>).fontSize).toBe(
      typography.small.fontSize,
    );
  });

  it('motion: the choice wins over the phone, and following the phone brings it back', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    render(<Fixture />);
    await flush();
    expect(screen.getByTestId('motion')).toHaveTextContent('still');
    keep({ motion: 'full' });
    expect(screen.getByTestId('motion')).toHaveTextContent('moving');
    keep({ motion: 'system' });
    expect(screen.getByTestId('motion')).toHaveTextContent('still');
  });

  it('contrast: quiet text and hairlines take the strong roles the theme already has', async () => {
    const borders = () =>
      [...JSON.stringify(screen.toJSON()).matchAll(/"borderColor":"(#\w+)"/g)].map((m) => m[1]);
    render(<Fixture />);
    await flush();
    expect(borders()).toContain(color.borderSubtle);
    keep({ contrast: 'high' });
    expect(styleOf('quiet').color).toBe(color.textPrimary);
    expect(new Set(borders())).toEqual(new Set([color.borderStrong]));
  });

  it('vibration and video: off means off, and video waits while motion is reduced', async () => {
    render(<Fixture />);
    await flush();
    tapHaptic();
    expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);
    keep({ haptics: false, autoplay: true, motion: 'reduce' });
    tapHaptic();
    expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);
    expect(all()).toMatchObject({ haptics: false, autoplay: false, reduceMotion: true });
    keep({ autoplay: true });
    expect(all()).toMatchObject({ autoplay: true });
  });
});

describe('SMC-29: the phone and the account stay together', () => {
  it('loads after sign-in, keeps a copy for the next launch and drops it on sign-out', async () => {
    const set = jest.spyOn(SecureStore, 'setItemAsync').mockResolvedValue();
    const drop = jest.spyOn(SecureStore, 'deleteItemAsync').mockResolvedValue();
    server.prefs = { ...D, text_step: 1 };
    const { rerender } = render(<AccessibilitySync />);
    await flush();
    expect(currentAccessibility()).toMatchObject({ userId: baseMe.id, prefs: { text_step: 1 } });
    expect(set).toHaveBeenLastCalledWith(ACCESSIBILITY_KEY, expect.stringContaining(baseMe.id));
    mockAuth.state = { kind: 'signed_out' };
    rerender(<AccessibilitySync />);
    expect(currentAccessibility()).toBeNull();
    expect(drop).toHaveBeenCalledWith(ACCESSIBILITY_KEY);
  });

  it("never shows one member another member's choices", async () => {
    keep({ text_step: 2 }, { userId: 'someone-else', pending: true });
    render(<AccessibilitySync />);
    expect(currentAccessibility()).toBeNull();
    await flush();
    expect(currentAccessibility()).toMatchObject({ userId: baseMe.id, prefs: D });
    expect(puts()).toEqual([]);
  });

  it('follows the phone alone while the switch is off', async () => {
    server.on = false;
    keep({ text_step: 2 });
    render(<AccessibilitySync />);
    await flush();
    expect(currentAccessibility()).toBeNull();
    expect(mockRequest.mock.calls.filter(([p]) => p === PATH)).toEqual([]);
  });

  it('sends a choice that never reached the account, instead of losing it', async () => {
    keep({ contrast: 'high' }, { pending: true });
    render(<AccessibilitySync />);
    await flush();
    expect(puts()).toHaveLength(1);
    expect(currentAccessibility()).toMatchObject({ pending: false, prefs: { contrast: 'high' } });
  });

  it('ignores a slow answer that arrives after sign-out or after a newer choice', async () => {
    const answers: ((p: AccessibilityPrefs) => void)[] = [];
    const usual = mockRequest.getMockImplementation()!;
    mockRequest.mockImplementation((path, opts) =>
      path === PATH && !opts?.method
        ? new Promise((resolve) => answers.push(resolve))
        : usual(path, opts),
    );
    const { rerender } = render(<AccessibilitySync />);
    await flush();
    keep({ text_step: 2 }, { pending: true });
    await act(() => Promise.resolve(answers[0]!({ ...D, text_step: 1 })));
    expect(currentAccessibility()?.prefs.text_step).toBe(2);
    act(() => setAccessibility(null));
    mockAuth.state = { kind: 'loading' };
    rerender(<AccessibilitySync />);
    mockAuth.state = { kind: 'signed_in', me: baseMe };
    rerender(<AccessibilitySync />);
    await flush();
    mockAuth.state = { kind: 'signed_out' };
    rerender(<AccessibilitySync />);
    await act(() => Promise.resolve(answers.at(-1)!({ ...D, text_step: 1 })));
    await flush();
    expect(currentAccessibility()).toBeNull();
  });

  it('forgets the choices when the server says the feature is off', async () => {
    keep({ text_step: 2 });
    server.fail = new ApiError('NOT_FOUND', 404, 'r');
    render(<AccessibilitySync />);
    await flush();
    expect(currentAccessibility()).toBeNull();
  });
});

describe('SMC-29: the Accessibility screen (S-26)', () => {
  const open = async () => {
    show(<AccessibilityScreen />);
    await flush();
  };

  it('applies and saves each choice, and keeps the others', async () => {
    await open();
    const steps: [string, string, Partial<AccessibilityPrefs>][] = [
      ['radio', 'Largest', { text_step: 2 }],
      ['radio', 'Reduce motion', { motion: 'reduce' }],
      ['radio', 'Higher contrast', { contrast: 'high' }],
      ['switch', 'Vibration', { haptics: false }],
    ];
    let expected: AccessibilityPrefs = D;
    for (const [role, name, change] of steps) {
      fireEvent.press(screen.getByRole(role, { name }));
      expected = { ...expected, ...change };
      expect(currentAccessibility()?.prefs).toEqual(expected);
      await flush();
      expect(server.prefs).toEqual(expected);
      expect(screen.getByText('Saved')).toBeTruthy();
    }
    expect(screen.getByRole('radio', { name: 'Largest' })).toBeChecked();
    expect(screen.getByRole('switch', { name: 'Vibration' })).not.toBeChecked();
  });

  it('shows the screen reader as always on, not as a switch', async () => {
    await open();
    expect(screen.getByLabelText('Screen reader support, Always on')).toBeTruthy();
    expect(screen.getAllByRole('switch')).toHaveLength(1);
  });

  it('says when a choice was not saved, keeps it here and sends it again', async () => {
    await open();
    server.fail = new NetworkError('r', false);
    fireEvent.press(screen.getByRole('radio', { name: 'Larger' }));
    await flush();
    expect(screen.getByText(/Not saved to your account/)).toBeTruthy();
    expect(currentAccessibility()).toMatchObject({ pending: true, prefs: { text_step: 1 } });
    server.fail = null;
    fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    await flush();
    expect(server.prefs.text_step).toBe(1);
    expect(screen.getByText('Saved')).toBeTruthy();
  });

  it('sends only the newest of several quick choices last', async () => {
    await open();
    fireEvent.press(screen.getByRole('radio', { name: 'Larger' }));
    fireEvent.press(screen.getByRole('radio', { name: 'Largest' }));
    fireEvent.press(screen.getByRole('radio', { name: 'Same as device' }));
    await flush();
    expect(server.prefs.text_step).toBe(0);
    expect(puts()).toHaveLength(2);
    expect(currentAccessibility()).toMatchObject({ pending: false, prefs: { text_step: 0 } });
  });

  it('offers to try again when the settings cannot be read', async () => {
    server.fail = new NetworkError('r', false);
    await open();
    expect(screen.getByText(/could not load your settings/)).toBeTruthy();
  });
});
