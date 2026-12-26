import { act, renderHook } from '@testing-library/react-native';
import { heardAnswer, lastSyncAt, markSynced, resetLastSync, useLastSync } from './last-sync';

// UX-03 gap (phone walk 21 Dec): the offline strip had no "Last synced" time. The time is when
// the phone last heard back from the server, kept for the whole app.
describe('last-sync', () => {
  afterEach(() => resetLastSync());

  it('is unknown until the server answers once', () => {
    expect(lastSyncAt()).toBeNull();
  });

  it('records the time of the latest answer', () => {
    const at = new Date(2026, 11, 21, 17, 42);
    markSynced(at);
    expect(lastSyncAt()?.getTime()).toBe(at.getTime());
  });

  it('tells a mounted screen when it changes', () => {
    const { result } = renderHook(() => useLastSync());
    expect(result.current).toBeNull();
    const at = new Date(2026, 11, 21, 9, 5);
    act(() => markSynced(at));
    expect(result.current?.getTime()).toBe(at.getTime());
  });

  it('does not count an answer the phone gave itself while offline', async () => {
    await heardAnswer(() => Promise.resolve(true));
    expect(lastSyncAt()).toBeNull();
    await heardAnswer(() => Promise.resolve(false));
    expect(lastSyncAt()).not.toBeNull();
  });
});
