import { act, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { IN_ORDER_WAIT_MS, InOrder } from './InOrder';

/** UX-06: the project page fills from the top down, so nothing already on it moves. */
const part = (key: string, ready: boolean, empty = false) => ({
  key,
  ready,
  empty,
  loads: true,
  node: <Text>{key}</Text>,
});

afterEach(() => jest.useRealTimers());

it('keeps a part that answered early out of sight until those above it are in', () => {
  const r = render(<InOrder parts={[part('Brief', false), part('Jobs', true)]} />);
  expect(screen.queryByText('Jobs')).toBeNull();
  // Mounted all the same, so a part that loads for itself is already loading.
  expect(screen.getByText('Jobs', { includeHiddenElements: true })).toBeOnTheScreen();
  expect(screen.getByTestId('in-order-loading')).toBeOnTheScreen();
  r.rerender(<InOrder parts={[part('Brief', true), part('Jobs', true)]} />);
  expect(screen.getByText('Brief')).toBeVisible();
  expect(screen.getByText('Jobs')).toBeVisible();
  expect(screen.queryByTestId('in-order-loading')).toBeNull();
});

it('a part with nothing to show takes no room', () => {
  render(<InOrder parts={[part('Shortlist', true, true), part('People', true)]} />);
  expect(screen.queryByText('Shortlist')).toBeNull();
  expect(screen.getByText('People')).toBeVisible();
});

it('one slow answer does not hide the rest for long', () => {
  jest.useFakeTimers();
  render(<InOrder parts={[part('Brief', false), part('Jobs', true)]} />);
  expect(screen.queryByText('Jobs')).toBeNull();
  act(() => jest.advanceTimersByTime(IN_ORDER_WAIT_MS));
  expect(screen.getByText('Jobs')).toBeVisible();
});
