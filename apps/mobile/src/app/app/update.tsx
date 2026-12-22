import { router } from 'expo-router';
import { Linking } from 'react-native';
import { ForceUpdateScreen } from '@/components/States';
import { updateStoreUrl } from '@/lib/push';

/**
 * `/app/update`: where the NTF-70 notice opens when the store page is unknown (D-P11-35). It is
 * opened by a notice, not forced, so it offers "Not now" back to where the member was, or Home
 * when this was the first screen (UX-01 dead end P1).
 */
export default function UpdateRoute() {
  const url = updateStoreUrl();
  return (
    <ForceUpdateScreen
      onUpdate={url ? () => void Linking.openURL(url) : undefined}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/home'))}
    />
  );
}
