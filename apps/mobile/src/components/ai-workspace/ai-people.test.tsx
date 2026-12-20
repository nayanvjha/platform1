import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native';
import type { PickedImage } from '@/lib/upload';
import { IntakeStatus, usePhotoIntake } from './PhotoIntake';

// AI-PEOPLE (D-15): a room photo with people in it. With the switch on the server answers
// people_present and the member chooses "Keep the people" or "Remove people from the design"
// (default remove) before the project is made; the choice goes to the caller. With the switch off
// the server never says people_present, so the flow is as before. The photo is a TEST FIXTURE.

const mockIntake = jest.fn<Promise<unknown>, [unknown, unknown]>();
jest.mock('@/lib/photo-intake', () => ({
  STILL_CHECKING_RETRY_MS: 5000,
  intakeStart: () => ({ kind: 'upload' }),
  intakePhoto: (p: unknown, o: unknown) => mockIntake(p, o),
  sampleAsPicked: jest.fn(),
}));
jest.mock('@/lib/ai', () => ({ aiApi: { removeFile: () => Promise.resolve() } }));
jest.mock('@/lib/room-photo', () => ({ pickRoomPhoto: jest.fn() }));
jest.mock('@/lib/session/store', () => ({ sessionStore: { get: () => Promise.resolve('token') } }));

const PICKED: PickedImage = { uri: 'file:///fixture/room.jpg', width: 1200, height: 900 };
const ROOM = { setId: '00000000-0000-4000-8000-000000000002', lowResolution: false };
const FILE = '00000000-0000-4000-8000-000000000003';

const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  });
};

afterEach(() => mockIntake.mockReset());

describe('room photo with people (AI-PEOPLE)', () => {
  it('asks the check to report people only when the caller says the switch is on', async () => {
    mockIntake.mockResolvedValue({ kind: 'aborted' });
    const off = renderHook(() => usePhotoIntake(jest.fn()));
    act(() => off.result.current.start(PICKED));
    await flush();
    expect(mockIntake.mock.calls[0]![1]).not.toHaveProperty('allowPeople');
    const on = renderHook(() => usePhotoIntake(jest.fn(), { allowPeople: true }));
    act(() => on.result.current.start(PICKED));
    await flush();
    expect(mockIntake.mock.calls[1]![1]).toMatchObject({ allowPeople: true });
  });

  it('no people (switch off or none seen): hands on at once with no choice', async () => {
    mockIntake.mockResolvedValue({ kind: 'checked', fileId: FILE, result: 'good', room: ROOM });
    const ready = jest.fn();
    const h = renderHook(() => usePhotoIntake(ready));
    act(() => h.result.current.start(PICKED));
    await flush();
    expect(ready).toHaveBeenCalledWith(ROOM.setId, undefined);
  });

  it('people seen: shows the choice with remove as the default, the estimated label and consent', async () => {
    mockIntake.mockResolvedValue({
      kind: 'checked',
      fileId: FILE,
      result: 'good',
      room: ROOM,
      people: true,
    });
    const ready = jest.fn();
    const h = renderHook(() => usePhotoIntake(ready));
    act(() => h.result.current.start(PICKED));
    await flush();
    expect(ready).not.toHaveBeenCalled();
    expect(h.result.current.state).toEqual({ k: 'people', room: ROOM, choice: 'remove' });
    render(<IntakeStatus intake={h.result.current} />);
    expect(screen.getByText('There are people in this photo')).toBeTruthy();
    expect(screen.getByTestId('ws-people-remove').props.accessibilityState).toEqual({
      checked: true,
    });
    expect(screen.getByTestId('ws-people-keep').props.accessibilityState).toEqual({
      checked: false,
    });
    expect(
      screen.getByText(
        'Parts of the room the people hid are estimated by Tatva AI, never measured.',
      ),
    ).toBeTruthy();
    expect(screen.getByTestId('ws-people-consent')).toBeTruthy();
  });

  it('Continue with the default carries remove; choosing keep carries keep', async () => {
    for (const pick of ['remove', 'keep'] as const) {
      mockIntake.mockResolvedValue({
        kind: 'checked',
        fileId: FILE,
        result: 'good',
        room: ROOM,
        people: true,
      });
      const ready = jest.fn();
      const h = renderHook(() => usePhotoIntake(ready));
      act(() => h.result.current.start(PICKED));
      await flush();
      const shown = render(<IntakeStatus intake={h.result.current} />);
      if (pick === 'keep') {
        fireEvent.press(screen.getByTestId('ws-people-keep'));
        shown.rerender(<IntakeStatus intake={h.result.current} />);
      }
      fireEvent.press(screen.getByTestId('ws-people-continue'));
      await flush();
      expect(ready).toHaveBeenCalledWith(ROOM.setId, { people: pick });
      shown.unmount();
    }
  });

  it('a warning on a photo with people: Use it anyway leads to the choice, not straight on', async () => {
    mockIntake.mockResolvedValue({
      kind: 'checked',
      fileId: FILE,
      result: 'too_dark',
      room: ROOM,
      people: true,
    });
    const ready = jest.fn();
    const h = renderHook(() => usePhotoIntake(ready));
    act(() => h.result.current.start(PICKED));
    await flush();
    expect(h.result.current.state.k).toBe('warn');
    act(() => h.result.current.accept());
    expect(h.result.current.state).toEqual({ k: 'people', room: ROOM, choice: 'remove' });
    expect(ready).not.toHaveBeenCalled();
  });

  it('a refused photo (document, switch off person) stays a refusal line', async () => {
    mockIntake.mockResolvedValue({ kind: 'refused', reason: 'person' });
    const h = renderHook(() => usePhotoIntake(jest.fn()));
    act(() => h.result.current.start(PICKED));
    await flush();
    expect(h.result.current.state).toEqual({
      k: 'refused',
      text: 'This photo shows a person. Use a photo of the room only.',
    });
  });
});
