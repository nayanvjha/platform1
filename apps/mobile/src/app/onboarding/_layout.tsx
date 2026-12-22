import { Stack } from 'expo-router';
import { useFeatures } from '@/lib/features';
import { color } from '@/theme';

export default function OnboardingLayout() {
  // UX-05: the switches are read on the way in, so the steps below can use the last answer.
  useFeatures();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        gestureEnabled: false,
        contentStyle: { backgroundColor: color.bgPage },
      }}
    />
  );
}
