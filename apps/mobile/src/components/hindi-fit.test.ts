import { Platform } from 'react-native';
import { chipFit, hindiFit } from './Text';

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

describe('chipFit', () => {
  const os = Platform.OS;
  afterEach(() => {
    Platform.OS = os;
  });

  it('keeps the last word of a chip on Android only, and leaves one word alone', () => {
    Platform.OS = 'android';
    expect(chipFit('Anyone with the link')?.children).toBe('Anyone with the link\u00A0\u00A0');
    expect(chipFit('Private')).toBeNull();
    Platform.OS = 'ios';
    expect(chipFit('Anyone with the link')).toBeNull();
  });
});
