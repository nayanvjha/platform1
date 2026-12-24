import { screen } from '@testing-library/react-native';
import type * as React from 'react';
import { ApiError } from '@/lib/api';
import { moodboardsApi } from '@/lib/moodboards';
import { wrap as render } from '../project-record/testing';
import { MoodboardListScreen } from './MoodboardListScreen';
import { MOODBOARD } from './copy';

/** The Moodboards list from this phone's copy: one notice, and only when the bar's strip is not there. */
let mockOffline = false;
jest.mock('../States', () => ({
  ...jest.requireActual<object>('../States'),
  useOffline: () => mockOffline,
}));
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<object>('@/lib/features'),
  useFeatures: () => ({
    mvx_moodboard_entry: { state: 'on', missing: [] },
    canvas_phone: { state: 'on', missing: [] },
  }),
}));
jest.mock('@/lib/offline-cache', () => ({
  ...jest.requireActual<object>('@/lib/offline-cache'),
  readCache: () => Promise.resolve({ value: { data: [] }, savedAt: '2026-12-24T09:00:00.000Z' }),
  writeCache: () => undefined,
}));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual<typeof React>('react');
  return {
    router: { push: jest.fn(), back: jest.fn(), canGoBack: () => true },
    useNavigation: () => ({ addListener: () => () => undefined, dispatch: jest.fn() }),
    useFocusEffect: (cb: () => void | (() => void)) => useEffect(cb, [cb]),
  };
});
const list = jest.spyOn(moodboardsApi, 'list');

it('offline: leaves the notice to the bar, and says why a new one cannot be started', async () => {
  mockOffline = true;
  render(<MoodboardListScreen projectId={null} />);
  expect(await screen.findByText(MOODBOARD.offlineCreate)).toBeTruthy();
  expect(await screen.findByText(MOODBOARD.emptyTitle)).toBeTruthy();
  expect(screen.queryByText(MOODBOARD.keptCopy)).toBeNull();
  expect(list).not.toHaveBeenCalled();
});

it('online, when the list fails to load: says it is from the last visit', async () => {
  mockOffline = false;
  list.mockRejectedValue(new ApiError('UNEXPECTED_RESPONSE', 500, 'req-1'));
  render(<MoodboardListScreen projectId={null} />);
  expect(await screen.findByText(MOODBOARD.keptCopy)).toBeTruthy();
});
