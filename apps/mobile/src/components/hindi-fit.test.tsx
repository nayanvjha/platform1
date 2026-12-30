import { render, screen, within } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { FilterChip } from './Display';
import { hindiFit, hindiHeight } from './Text';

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

/** Section headings lost the tips of their marks at text size 1.3 (seen 30 Dec 2026). */
describe('hindiHeight', () => {
  it('gives Hindi one and a half times its size, and more only when the role has more', () => {
    expect(hindiHeight('यह प्रोजेक्ट कहाँ पहुँचा', 'title2', null)).toEqual({ lineHeight: 32 });
    expect(hindiHeight('जारी रखें', 'title3', null, 1.3)).toEqual({ lineHeight: 36 });
    expect(hindiHeight('सेव करें', 'bodyLg', null)).toBeNull();
    expect(hindiHeight('Continue', 'title2', null)).toBeNull();
  });
});

describe('a chip of several words (FilterChip)', () => {
  const os = Platform.OS;
  afterEach(() => {
    Platform.OS = os;
  });
  const drawn = (label: string) => {
    render(<FilterChip label={label} selected={false} onPress={jest.fn()} />);
    const text = within(screen.getByLabelText(label)).getByText(/./, { normalizer: (t) => t });
    const words = text.props.children as unknown;
    screen.unmount();
    return words;
  };

  it('is drawn with room for its last word on Android only; one word is left alone', () => {
    Platform.OS = 'android';
    expect(drawn('Anyone with the link')).toBe('\u00A0Anyone with the link\u00A0');
    expect(drawn('Private')).toBe('Private');
    Platform.OS = 'ios';
    expect(drawn('Anyone with the link')).toBe('Anyone with the link');
  });
});
