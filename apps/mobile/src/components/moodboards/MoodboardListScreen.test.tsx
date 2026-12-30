import { act, fireEvent, screen } from '@testing-library/react-native';
import { useState } from 'react';
import type * as React from 'react';
import { Modal } from 'react-native';
import { ApiError } from '@/lib/api';
import { moodboardsApi } from '@/lib/moodboards';
import { spineApi } from '@/lib/project-spine';
import { wrap as render } from '../project-record/testing';
import { MoodboardListScreen } from './MoodboardListScreen';
import { MOODBOARD } from './copy';

/** The Moodboards list from this phone's copy: one notice, and only when the bar's strip is not there. */
let mockOffline = false;
let mockEntry = 'on';
jest.mock('../States', () => ({
  ...jest.requireActual<object>('../States'),
  useOffline: () => mockOffline,
}));
jest.mock('@/lib/features', () => ({
  ...jest.requireActual<object>('@/lib/features'),
  useFeatures: () => ({
    mvx_moodboard_entry: { state: mockEntry, missing: [] },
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

it('the start sheet has its window ready while the finger is still on the button', async () => {
  mockOffline = false;
  list.mockRejectedValue(new ApiError('UNEXPECTED_RESPONSE', 500, 'req-2'));
  render(<MoodboardListScreen projectId={null} />);
  const button = await screen.findByTestId('moodboard-new');
  const sheets = () => screen.UNSAFE_getAllByType(Modal).map((m) => m.props);
  expect(sheets().some((m) => m.visible)).toBe(false);
  fireEvent(button, 'pressIn');
  // Up without the phone's own slide, which kept the sheet past 300 ms (MB-01 AC-1).
  expect(sheets().filter((m) => m.visible)).toEqual([
    expect.objectContaining({ animationType: 'none' }),
  ]);
  fireEvent(button, 'pressOut');
  fireEvent.press(button);
  expect(await screen.findByTestId('moodboard-start')).toBeTruthy();
});

it('switched off: says so, with a way back', () => {
  mockEntry = 'off';
  render(<MoodboardListScreen projectId={null} />);
  expect(screen.getByText(MOODBOARD.off)).toBeTruthy();
  expect(screen.getByLabelText('Back')).toBeTruthy();
  mockEntry = 'on';
});

it('a new one is saved to the project the page is on, also after another is chosen at the top', async () => {
  mockOffline = false;
  list.mockRejectedValue(new ApiError('UNEXPECTED_RESPONSE', 500, 'req-3'));
  const mine = (id: string, name: string) => ({ id, name, role: 'owner', invite_id: null });
  jest.spyOn(spineApi, 'projects').mockResolvedValue({
    data: [mine('p-1', 'My designs'), mine('p-2', 'Asha home')],
  } as unknown as Awaited<ReturnType<typeof spineApi.projects>>);
  let choose: (id: string) => void = () => undefined;
  function Page() {
    const [project, setProject] = useState<string | null>(null);
    choose = setProject;
    return <MoodboardListScreen projectId={project} start />;
  }
  render(<Page />);
  expect(await screen.findByText(MOODBOARD.savingTo('My designs'))).toBeTruthy();
  act(() => choose('p-2'));
  expect(await screen.findByText(MOODBOARD.savingTo('Asha home'))).toBeTruthy();
});
