import { render } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { OfflineBanner } from '@/components/States';

/**
 * For tests: whether the app's general offline strip would show over the page on screen now. Call it
 * last: `screen` points at the strip afterwards. In the app the strip is always there and hears every
 * change; a page that listens to the connection by itself passes `goOffline` so it hears it here too.
 */
export function appStripShows(goOffline?: () => void): boolean {
  const strip = render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 47, left: 0, right: 0, bottom: 34 },
      }}
    >
      <OfflineBanner />
    </SafeAreaProvider>,
  );
  goOffline?.();
  return strip.queryByText('You are offline') !== null;
}
