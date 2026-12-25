import { useWindowDimensions } from 'react-native';
import { IDEAS } from './copy';

/** From this text size on, a long hint is cut short. */
const LARGE = 1.1;

export function useLargeText(): boolean {
  return useWindowDimensions().fontScale > LARGE;
}

/** The search field's hint, short enough to be read whole when the phone's text is large. */
export function useSearchHint(besideCancel = false): string {
  if (!useLargeText()) return IDEAS.searchPlaceholder;
  return besideCancel ? IDEAS.searchPlaceholderShortest : IDEAS.searchPlaceholderShort;
}
