import { hindiFit } from './Text';

/** Android measured Hindi labels too narrow and dropped their last word (design 114 to 119). */
describe('hindiFit', () => {
  it('gives a Hindi label room at its end, whole or in pieces', () => {
    expect(hindiFit('जारी रखें')).toEqual({
      textBreakStrategy: 'simple',
      children: 'जारी रखें  ',
    });
    expect(hindiFit([2, ' फ़ोटो'])?.children).toBe('2 फ़ोटो  ');
  });
  it('leaves English, nested text and nothing alone', () => {
    expect(hindiFit('Continue')).toBeNull();
    expect(hindiFit(['Hi', { type: 'x' } as never])).toBeNull();
    expect(hindiFit(undefined)).toBeNull();
  });
});
