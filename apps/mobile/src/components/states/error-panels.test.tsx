import { fireEvent, render, screen } from '@testing-library/react-native';
import { readdirSync, readFileSync } from 'fs';
import { join, relative } from 'path';
import CollectionNodeRoute from '@/app/collections/[family]/[node]';
import FamilyRoute from '@/app/collections/[family]/index';
import NamedCollectionRoute from '@/app/collections/c/[slug]';
import { collectionFor, loadTree, namedCollection } from '@/lib/collections';
import type * as CollectionsModule from '@/lib/collections';
import type * as ReactNode from 'react';

/** UX-03 AC-7 (OX-7): every error panel offers Retry, or is a notice under a screen with Back. */
jest.mock('@/lib/collections', () => ({
  ...jest.requireActual<typeof CollectionsModule>('@/lib/collections'),
  loadTree: jest.fn(),
  collectionFor: jest.fn(),
  namedCollection: jest.fn(),
}));
jest.mock('@/components/collections/CollectionsGate', () => ({
  CollectionsGate: ({ children }: { children: ReactNode.ReactNode }) => <>{children}</>,
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
  useLocalSearchParams: () => ({ family: 'rooms', node: 'kitchen', slug: 'diwali' }),
}));
jest.mock('@/lib/analytics', () => ({ track: jest.fn() }));
jest.mock('@/lib/error-events', () => ({ trackErrorShown: jest.fn() }));

const SRC = join(__dirname, '../..');
const WEB = join(SRC, '../../web/src');
const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? sources(join(dir, e.name))
      : e.name.endsWith('.tsx') && !e.name.includes('.test.')
        ? [join(dir, e.name)]
        : [],
  );

/** Every `<ErrorState …>` or `<ErrorPanel …>` opening tag, with braces respected. */
function panels(file: string): string[] {
  const s = readFileSync(file, 'utf8');
  return [...s.matchAll(/<(ErrorState|ErrorPanel)\b/g)].map((m) => {
    let i = m.index + m[0].length;
    for (let depth = 0; i < s.length && !(s[i] === '>' && depth === 0); i += 1) {
      if (s[i] === '{') depth += 1;
      if (s[i] === '}') depth -= 1;
    }
    return s.slice(m.index, i + 1);
  });
}

const WAY_ON = /\b(onRetry|onBack|action)=|\{\.\.\./;
/** A screen that draws its own on-screen Back. */
const BACK_HEADER = /<(PushedScreen|ProScreen|JobAppBar)\b|variant(=|: )["']back["']/;

describe('UX-03 AC-7: error panels offer Retry or Back', () => {
  it('holds for every phone panel', () => {
    const bad: string[] = [];
    let total = 0;
    for (const file of sources(SRC)) {
      const found = panels(file);
      total += found.length;
      const back = BACK_HEADER.test(readFileSync(file, 'utf8'));
      for (const tag of found) if (!WAY_ON.test(tag) && !back) bad.push(relative(SRC, file));
    }
    expect(total).toBeGreaterThan(100);
    expect(bad).toEqual([]);
  });

  it('holds for every web panel: each one offers Retry', () => {
    const tags = sources(WEB).flatMap(panels);
    expect(tags.length).toBeGreaterThanOrEqual(15);
    expect(tags.filter((t) => !WAY_ON.test(t))).toEqual([]);
  });

  it.each([
    ['a family', FamilyRoute, loadTree],
    ['a node', CollectionNodeRoute, collectionFor],
    ['a named collection', NamedCollectionRoute, namedCollection],
  ])('%s that fails to load can be tried again', async (_name, Route, load) => {
    const mocked = load as jest.Mock;
    jest.mocked(loadTree).mockResolvedValue({ data: [] } as never);
    mocked.mockReset().mockRejectedValue(new Error('offline'));
    render(<Route />);
    fireEvent.press(await screen.findByText('Try again'));
    await screen.findByText('Try again');
    expect(mocked).toHaveBeenCalledTimes(2);
  });
});
