import { View } from 'react-native';
import { useOfflineStripHeight } from '@/lib/offline-strip';

/** Room under a page's top bar for the app's offline strip, so the strip covers nothing. */
export function OfflineStripRoom() {
  const height = useOfflineStripHeight();
  return height > 0 ? <View style={{ height }} testID="offline-strip-room" /> : null;
}
