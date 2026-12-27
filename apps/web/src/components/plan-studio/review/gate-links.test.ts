import { describe, expect, it } from 'vitest';
import { lookFromSearch, ownerGateHrefs, reviewerGateHrefs } from './gate-links';

/** PS-05 (section 6): the addresses a refusal on an approval page leads to, and how they are read. */
describe('PS-05 gate links', () => {
  it('what is written is what is read', () => {
    for (const hrefs of [ownerGateHrefs('p'), reviewerGateHrefs('r')]) {
      const search = (href: string) => href.slice(href.indexOf('?'));
      expect(lookFromSearch(search(hrefs.checks))).toEqual([]);
      expect(lookFromSearch(search(hrefs.show(['w1', 'room2'])))).toEqual(['w1', 'room2']);
    }
  });

  it('an ordinary address asks for nothing, and only element ids are read', () => {
    expect(lookFromSearch('?plan=p')).toBeNull();
    expect(lookFromSearch('?checks=1&show=w1,<b>,a%20b,')).toEqual(['w1']);
    expect(ownerGateHrefs('p').show(['a b'])).toBe('/studio/plan?plan=p&checks=1');
  });
});
