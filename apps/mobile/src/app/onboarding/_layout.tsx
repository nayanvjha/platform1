import { Stack } from 'expo-router';
import { useFeatures } from '@/lib/features';
import { usePageMotion } from '@/lib/page-motion';
import { color } from '@/theme';

export default function OnboardingLayout() {
  const page = usePageMotion();
  // UX-05: the switches are read on the way in, so the steps below can use the last answer.
  useFeatures();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: page(),
        gestureEnabled: false,
        contentStyle: { backgroundColor: color.bgPage },
      }}
    />
  );
}
