import { act, renderHook } from '@testing-library/react-native';
import { useState } from 'react';
import type * as ApiModule from '@/lib/api';
import { hideItem, useFollowHidden } from './member-controls';

jest.mock('@/lib/api', () => ({
  ...jest.requireActual<typeof ApiModule>('@/lib/api'),
  api: { request: () => Promise.resolve({ hidden: true }) },
}));

/** PT-03 FR-7: a design hidden on its own page leaves the grid behind it, and Undo puts it back. */
it('takes the tile out, and Undo puts it back where it was', async () => {
  const { result } = renderHook(() => {
    const [items, setItems] = useState(['a', 'b', 'c']);
    useFollowHidden(items, setItems, (i, { kind, id }) => kind === 'design' && i === id);
    return items;
  });
  const hide = (kind: 'design' | 'idea') =>
    hideItem({
      kind,
      id: 'b',
      from: 'detail',
      screenId: 'ST-02',
      remove: () => () => undefined,
      onFailed: jest.fn(),
    });
  await act(async () => void (await hide('idea')));
  expect(result.current).toEqual(['a', 'b', 'c']);
  let done: Awaited<ReturnType<typeof hide>> = null;
  await act(async () => {
    done = await hide('design');
  });
  expect(result.current).toEqual(['a', 'c']);
  await act(async () => done!.undo());
  expect(result.current).toEqual(['a', 'b', 'c']);
});
