import { useIsFocused } from 'expo-router';

/**
 * Whether this screen is the one in front. In its own file so the test setup can answer for it: most
 * screen tests replace `expo-router`, and no test should poll unless it asks to.
 */
export function useScreenInFront(): boolean {
  return useIsFocused();
}
