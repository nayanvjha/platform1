import { Stack } from 'expo-router';
import { usePageMotion } from '@/lib/page-motion';
import { color } from '@/theme';

export default function SignInLayout() {
  const page = usePageMotion();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: page(),
        contentStyle: { backgroundColor: color.bgPage },
      }}
    />
  );
}
