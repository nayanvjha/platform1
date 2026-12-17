import * as Haptics from 'expo-haptics';
import { currentAccessibility } from './accessibility-store';

/**
 * SMC-29: small vibrations go through here, so a member who turned them off gets none. A phone
 * without a vibration motor refuses, which is not an error.
 */
export function tapHaptic(): void {
  if (currentAccessibility()?.prefs.haptics === false) return;
  void Promise.resolve(Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)).catch(
    () => undefined,
  );
}
