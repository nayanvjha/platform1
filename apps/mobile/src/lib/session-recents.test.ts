import { recentSearches } from './ideas';
import { setCacheScope } from './offline-cache';
import { sessionRecents } from './session-recents';

describe('session recents', () => {
  beforeEach(() => setCacheScope('a'));

  it('keeps the newest first, once each, up to the limit', () => {
    const r = sessionRecents<string>(2, (x) => x);
    for (const x of ['one', 'two', 'one', 'three']) r.add(x);
    expect(r.list()).toEqual(['three', 'one']);
  });

  it('belongs to the account that made it', () => {
    const r = sessionRecents<string>(6, (x) => x);
    r.add('rao residence');
    setCacheScope(null);
    expect(r.list()).toEqual([]);
    setCacheScope('b');
    r.add('mine');
    expect(r.list()).toEqual(['mine']);
    setCacheScope('a');
    expect(r.list()).toEqual([]);
  });

  it('Ideas searches follow the same rule, and one is removed whatever its capitals', () => {
    recentSearches.add('Warm kitchen');
    setCacheScope('b');
    expect(recentSearches.list()).toEqual([]);
    setCacheScope('a');
    recentSearches.remove('warm KITCHEN');
    expect(recentSearches.list()).toEqual([]);
  });
});
