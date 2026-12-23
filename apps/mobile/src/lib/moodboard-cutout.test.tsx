import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { CutoutBar } from '@/components/canvas/CutoutBar';
import { CUTOUT_WORDS as W } from '@/components/canvas/editing-copy';
import { cutoutApi } from './canvas/cutout';

/** MB-03: the Cut out strip. Offered or refused with a reason, cancelled, failed, and placed once. */
const DOC = 'd1';
const check = jest.spyOn(cutoutApi, 'check');
const start = jest.spyOn(cutoutApi, 'start');
const read = jest.spyOn(cutoutApi, 'read');
const cancel = jest.spyOn(cutoutApi, 'cancel');
const placed = { version: 6, merged: false, elements: [{ id: 'j1' }] } as never;
const onPlaced = jest.fn();
const onSay = jest.fn();
const bar = (o: Partial<Parameters<typeof CutoutBar>[0]> = {}) => (
  <CutoutBar docId={DOC} pictureId="p1" offline={false} onPlaced={onPlaced} onSay={onSay} {...o} />
);

beforeEach(() => {
  jest.useFakeTimers();
  [check, start, read, cancel, onPlaced, onSay].forEach((f) => (f as jest.Mock).mockReset());
  check.mockResolvedValue({ allowed: true, reason: null, job_id: null });
  start.mockResolvedValue({ job_id: 'j1' });
  read.mockResolvedValue({ status: 'running', element_id: null, placed: null });
  cancel.mockResolvedValue({ status: 'cancelled', element_id: null, placed: null });
});
afterEach(() => jest.useRealTimers());

it('works on it while the person goes on, then places it once', async () => {
  const view = render(bar());
  fireEvent.press(await screen.findByText(W.cutOut));
  expect(await screen.findByText(W.working)).toBeTruthy();
  // Choosing something else does not lose it.
  view.rerender(bar({ pictureId: null }));
  expect(screen.getByText(W.working)).toBeTruthy();
  read.mockResolvedValue({ status: 'done', element_id: 'j1', placed });
  await act(async () => void (await jest.advanceTimersByTimeAsync(2100)));
  expect(onPlaced).toHaveBeenCalledTimes(1);
  expect(onPlaced).toHaveBeenCalledWith(placed);
  expect(screen.queryByText(W.working)).toBeNull();
});

it('a picture that may not be cut out says why, and cannot be pressed', async () => {
  check.mockResolvedValue({ allowed: false, reason: 'not_yours', job_id: null });
  render(bar());
  expect(await screen.findByText(W.refused.not_yours)).toBeTruthy();
  fireEvent.press(screen.getByText(W.cutOut));
  expect(start).not.toHaveBeenCalled();
});

it('one left under way is picked up when the picture is chosen again', async () => {
  check.mockResolvedValue({ allowed: true, reason: null, job_id: 'j7' });
  render(bar());
  expect(await screen.findByText(W.working)).toBeTruthy();
  expect(read).toHaveBeenCalledWith('j7');
});

it('a failure leaves the picture and says what to try; Cancel stops it', async () => {
  read.mockResolvedValueOnce({ status: 'failed', element_id: null, placed: null });
  render(bar());
  fireEvent.press(await screen.findByText(W.cutOut));
  await waitFor(() => expect(onSay).toHaveBeenCalledWith(W.failed));
  expect(onPlaced).not.toHaveBeenCalled();
  fireEvent.press(await screen.findByText(W.cutOut));
  fireEvent.press(await screen.findByText(W.cancel));
  await waitFor(() => expect(onSay).toHaveBeenCalledWith(W.cancelled));
  expect(cancel).toHaveBeenCalledWith('j1');
});

it('offline it is not offered, with the reason', () => {
  render(bar({ offline: true }));
  expect(screen.getByText(W.offline)).toBeTruthy();
});
