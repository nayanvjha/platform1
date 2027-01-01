import { Stack } from 'expo-router';
import { usePageMotion } from '@/lib/page-motion';

/** G-08: collections screens are pushed screens (not tabs), with their own app bars. */
export default function CollectionsLayout() {
  const page = usePageMotion();
  return <Stack screenOptions={{ headerShown: false, animation: page() }} />;
}
