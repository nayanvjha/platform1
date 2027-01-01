import NetInfo from '@react-native-community/netinfo';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native';
import { DESIGNER_COPY } from '@tatva/contracts';
import { Linking } from 'react-native';
import type { PickedImage } from '@/lib/upload';
import { IntakeStatus, PhotoIntake, RESUME_DELAY_MS, usePhotoIntake } from './PhotoIntake';

// AHS-P08.5: the photo intake with the photo tools on: the formats line, the 2,048 px resize,
// "Sending photo" and "Reading the room", and a transfer that pauses offline and starts again.
// The picked photo is a TEST FIXTURE; nothing is sent.

type IntakeOpts = {
  maxEdge?: number;
  onProgress?: (p: number) => void;
  onChecking?: () => void;
};
const mockIntake = jest.fn<Promise<unknown>, [unknown, IntakeOpts]>();
jest.mock('@/lib/photo-intake', () => ({
  STILL_CHECKING_RETRY_MS: 5000,
  intakeStart: () => ({ kind: 'upload' }),
  intakePhoto: (p: unknown, o: IntakeOpts) => mockIntake(p, o),
  sampleAsPicked: jest.fn(),
}));
jest.mock('@/lib/ai', () => ({ aiApi: { removeFile: () => Promise.resolve() } }));
jest.mock('@/lib/room-photo', () => ({ pickRoomPhoto: jest.fn() }));
jest.mock('@/lib/session/store', () => ({ sessionStore: { get: () => Promise.resolve('token') } }));

const PICKED: PickedImage = { uri: 'file:///fixture/room.jpg', width: 4032, height: 3024 };
const fetchMock = NetInfo.fetch as unknown as jest.Mock;

const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  });
};

afterEach(() => {
  mockIntake.mockReset();
  fetchMock.mockImplementation(() =>
    Promise.resolve({ isConnected: true, isInternetReachable: true }),
  );
});

describe('photo intake with the photo tools', () => {
  it('switch on: the photo goes at 2,048 px, the stages are "Sending photo" then "Reading the room"', async () => {
    let opts: IntakeOpts = {};
    let finish: (v: unknown) => void = () => undefined;
    mockIntake.mockImplementation((_p, o) => {
      opts = o;
      return new Promise((r) => (finish = r));
    });
    const h = renderHook(() => usePhotoIntake(() => undefined, { photoTools: true }));
    act(() => h.result.current.start(PICKED));
    await flush();
    expect(opts.maxEdge).toBe(2048);
    act(() => opts.onProgress?.(0.4));
    const shown = render(<IntakeStatus intake={h.result.current} />);
    expect(screen.getByText('Sending photo 40%')).toBeTruthy();
    shown.unmount();
    act(() => opts.onChecking?.());
    render(<IntakeStatus intake={h.result.current} />);
    expect(screen.getByText('Reading the room')).toBeTruthy();
    act(() => finish({ kind: 'aborted' }));
    await flush();
  });

  it('switch off: the size and the words are as before', async () => {
    let opts: IntakeOpts = {};
    mockIntake.mockImplementation((_p, o) => {
      opts = o;
      return new Promise(() => undefined);
    });
    const h = renderHook(() => usePhotoIntake(() => undefined));
    act(() => h.result.current.start(PICKED));
    await flush();
    expect(opts.maxEdge).toBeUndefined();
    act(() => opts.onProgress?.(0.4));
    render(<IntakeStatus intake={h.result.current} />);
    expect(screen.getByText('Uploading 40%')).toBeTruthy();
  });

  it('the upload area says what it takes only with the switch on', () => {
    const on = renderHook(() => usePhotoIntake(() => undefined, { photoTools: true }));
    const a = render(
      <PhotoIntake intake={on.result.current} disabled={false} withConsent={(r) => r()} />,
    );
    expect(screen.getByTestId('ws-intake-types').props.children).toBe(
      'A clear photo in daylight, taken from a corner of the room, works best. JPEG, PNG or WebP, up to 12 MB.',
    );
    a.unmount();
    const off = renderHook(() => usePhotoIntake(() => undefined));
    render(<PhotoIntake intake={off.result.current} disabled={false} withConsent={(r) => r()} />);
    expect(screen.queryByTestId('ws-intake-types')).toBeNull();
  });

  it('a transfer the lost connection stopped pauses, then starts again once online', async () => {
    jest.useFakeTimers();
    try {
      mockIntake.mockResolvedValueOnce({ kind: 'failed', progress: 0.3 });
      mockIntake.mockImplementation(() => new Promise(() => undefined));
      fetchMock.mockImplementation(() =>
        Promise.resolve({ isConnected: false, isInternetReachable: false }),
      );
      const h = renderHook(() => usePhotoIntake(() => undefined, { photoTools: true }));
      act(() => h.result.current.start(PICKED));
      await flush();
      expect(h.result.current.state).toEqual({ k: 'queued', picked: PICKED, paused: true });
      render(<IntakeStatus intake={h.result.current} />);
      expect(
        screen.getByText('Upload paused. It starts again when you are back online.'),
      ).toBeTruthy();
      expect(mockIntake).toHaveBeenCalledTimes(1);
      act(() => jest.advanceTimersByTime(RESUME_DELAY_MS));
      await flush();
      expect(mockIntake).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it('switch off: a failed transfer is the error line, as before', async () => {
    mockIntake.mockResolvedValueOnce({ kind: 'failed', progress: 0.3 });
    fetchMock.mockImplementation(() =>
      Promise.resolve({ isConnected: false, isInternetReachable: false }),
    );
    const h = renderHook(() => usePhotoIntake(() => undefined));
    act(() => h.result.current.start(PICKED));
    await flush();
    expect(h.result.current.state.k).toBe('error');
  });

  // QA-02 AC-8: the photo already chosen is sent again, never picked again.
  it('a failed transfer offers Try again, which sends the same photo', async () => {
    mockIntake.mockResolvedValueOnce({ kind: 'failed', progress: 0.3 });
    const ready = jest.fn();
    const h = renderHook(() => usePhotoIntake(ready));
    act(() => h.result.current.start(PICKED));
    await flush();
    mockIntake.mockResolvedValueOnce({ kind: 'saved', room: { setId: 'set-1' } });
    render(<IntakeStatus intake={h.result.current} />);
    fireEvent.press(screen.getByText(DESIGNER_COPY.tryAgain));
    await flush();
    expect(mockIntake).toHaveBeenCalledTimes(2);
    expect(mockIntake.mock.calls[1]![0]).toBe(PICKED);
    expect(ready).toHaveBeenCalledWith('set-1', null);
  });

  it('a saved photo whose design could not be made is not uploaded twice', async () => {
    mockIntake.mockResolvedValueOnce({ kind: 'saved', room: { setId: 'set-1' } });
    const ready = jest.fn().mockResolvedValueOnce('Not made.').mockResolvedValueOnce(undefined);
    const h = renderHook(() => usePhotoIntake(ready));
    act(() => h.result.current.start(PICKED));
    await flush();
    render(<IntakeStatus intake={h.result.current} />);
    expect(screen.getByText('Not made.')).toBeTruthy();
    fireEvent.press(screen.getByText(DESIGNER_COPY.tryAgain));
    await flush();
    expect(ready).toHaveBeenCalledTimes(2);
    expect(mockIntake).toHaveBeenCalledTimes(1);
  });

  it.each(['camera', 'library'] as const)('a refused %s offers the way to Settings', (source) => {
    const open = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
    const h = renderHook(() => usePhotoIntake(() => undefined));
    render(<IntakeStatus intake={{ ...h.result.current, state: { k: 'denied', source } }} />);
    expect(screen.getByTestId('ws-intake-denied')).toBeTruthy();
    fireEvent.press(screen.getByText('Open settings'));
    expect(open).toHaveBeenCalledTimes(1);
    open.mockRestore();
  });
});
