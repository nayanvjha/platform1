import { renderHook } from '@testing-library/react-native';
import { Dimensions } from 'react-native';
import { IDEAS } from './copy';
import { useSearchHint } from './search-hint';

const before = Dimensions.get('window');
const at = (fontScale: number) => {
  Dimensions.set({ window: { ...before, fontScale } });
  return renderHook(() => useSearchHint()).result.current;
};
afterAll(() => Dimensions.set({ window: before }));

it('says the long hint at normal text and a short one that is not cut at large text', () => {
  expect(at(1)).toBe(IDEAS.searchPlaceholder);
  expect(at(1.3)).toBe('Search ideas');
});
