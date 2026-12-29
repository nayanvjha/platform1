// @vitest-environment jsdom
import { AddBoardItem } from '@tatva/contracts';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SaveIdea } from './SaveIdea';

/** PT-07: a photo-search result is saved as a library design, never as a portfolio photo. */
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const memberFetch = vi.fn<(path: string, schema: unknown, init?: { body?: unknown }) => unknown>();
vi.mock('@/lib/member-api', () => ({
  memberFetch: (path: string, schema: unknown, init?: { body?: unknown }) =>
    memberFetch(path, schema, init),
}));

const ID = '0192a000-0000-7000-8000-000000000001';

afterEach(() => vi.unstubAllGlobals());

describe('saving a library design on the website', () => {
  it('posts a body the board route accepts, naming the design', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, search: '', assign });
    // No board yet: the first is made, then the item is added; the add says signed out.
    memberFetch.mockImplementation((path) =>
      Promise.resolve(
        path.endsWith('/items')
          ? { ok: false, status: 401, code: 'UNAUTHORIZED', details: {} }
          : path === '/boards'
            ? { ok: true, status: 200, data: { id: ID, name: 'Saved ideas', data: [] } }
            : { ok: true, status: 200, data: { data: [] } },
      ),
    );
    const box = document.createElement('div');
    document.body.append(box);
    const root = createRoot(box);
    const flush = () =>
      act(async () => {
        for (let i = 0; i < 30; i += 1) await Promise.resolve();
      });
    act(() =>
      root.render(
        <SaveIdea
          ideaId={ID}
          libraryDesign
          title="Teak corner"
          roomType="living"
          sections={false}
          boardsPage={false}
        />,
      ),
    );
    for (let step = 0; step < 2 && assign.mock.calls.length === 0; step += 1) {
      const buttons = [...box.querySelectorAll('button')].filter((b) =>
        /save/i.test(b.textContent),
      );
      act(() => buttons.at(-1)!.click());
      await flush();
    }
    const add = memberFetch.mock.calls.find((c) => c[0].endsWith('/items'));
    expect(AddBoardItem.parse(add![2]!.body)).toEqual({ kind: 'library_design', design_id: ID });
    // Signed out: back to search, not to an idea page that does not exist.
    expect(assign.mock.calls[0]![0]).not.toContain('ideas');
    act(() => root.unmount());
  });
});
