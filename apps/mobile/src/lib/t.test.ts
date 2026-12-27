import { CATALOGUE } from '@tatva/contracts/copy/all';
import { resetLocale, setLocaleOverride } from './i18n';
import { catalogued, t } from './t';

/** UX-09 FR-1 and FR-2: the phone's `t` over the shared copy catalogue. */
const WORDS = catalogued({
  home: 'nav.tab.home',
  deep: { retry: 'states.error.retry' },
  own: (n: number) => `${t('nav.tab.home')} ${n}`,
});

beforeEach(() => resetLocale());
afterEach(() => jest.restoreAllMocks());

describe('t on the phone', () => {
  it('shows no Hindi draft on a phone set to Hindi, only after the person picks Hindi', () => {
    jest
      .spyOn(Intl, 'DateTimeFormat')
      .mockReturnValue({ resolvedOptions: () => ({ locale: 'hi-IN' }) } as Intl.DateTimeFormat);
    expect(CATALOGUE['nav.tab.home'].review).toBe('draft');
    expect(t('nav.tab.home')).toBe(CATALOGUE['nav.tab.home'].en);
    void setLocaleOverride('hi');
    expect(t('nav.tab.home')).toBe(CATALOGUE['nav.tab.home'].hi);
  });

  it('a copy object made of ids follows the language at every depth', () => {
    expect(WORDS.home).toBe('Home');
    expect(WORDS.own(2)).toBe('Home 2');
    void setLocaleOverride('hi');
    expect(WORDS.home).toBe(CATALOGUE['nav.tab.home'].hi);
    expect(WORDS.deep.retry).toBe(CATALOGUE['states.error.retry'].hi);
    expect(WORDS.own(2)).toBe(`${CATALOGUE['nav.tab.home'].hi} 2`);
  });
});
