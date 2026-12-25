import { useWindowDimensions } from 'react-native';
import { IDEAS } from './copy';

/** The search field's hint, short enough to be read whole when the phone's text is large. */
export function useSearchHint(): string {
  const { fontScale } = useWindowDimensions();
  return fontScale > 1.1 ? IDEAS.searchPlaceholderShort : IDEAS.searchPlaceholder;
}
