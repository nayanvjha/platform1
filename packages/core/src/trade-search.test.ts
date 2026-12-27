import { describe, expect, it } from 'vitest';
import { tradeMatches } from './trade-search';

const trade = (slug: string, name: string) => ({ slug, name });

describe('tradeMatches (HZ-01 section 6)', () => {
  it('finds a trade by its name, in any case, and by nothing typed at all', () => {
    expect(tradeMatches(trade('carpenters', 'Carpenter'), ' carp ')).toBe(true);
    expect(tradeMatches(trade('carpenters', 'Carpenter'), '')).toBe(true);
    expect(tradeMatches(trade('carpenters', 'Carpenter'), 'plumb')).toBe(false);
  });

  it.each([
    ['carpenters', 'Carpenter', 'बढ़ई'],
    ['carpenters', 'Carpenter', 'Badhai'],
    ['electricians', 'Electrician', 'बिजली'],
    ['contractors', 'Contractor', 'thekedar'],
    ['landscape', 'Landscape', 'माली'],
    ['false-ceiling', 'False Ceiling', 'POP'],
  ])('finds %s by another word for it: %s', (slug, name, typed) => {
    expect(tradeMatches(trade(slug, name), typed)).toBe(true);
  });

  it('a trade with no other words is still found by its name', () => {
    expect(tradeMatches(trade('brand-new', 'Brand New'), 'new')).toBe(true);
  });
});
