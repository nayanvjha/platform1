import { Stack } from 'expo-router';
import { FeatureGate } from '@/components/NotAvailable';
import { usePageMotion } from '@/lib/page-motion';
import { color } from '@/theme';

/**
 * The room designer route group (26-AI-DESIGN-PLATFORM). EC-003: it shows nothing until
 * `GET /app/features` answers, and "Not available" (spec 7.6) while `design_canvas` is off, so a
 * deep link never reaches a screen whose routes answer 404.
 */
export default function DesignLayout() {
  const page = usePageMotion();
  return (
    <FeatureGate ids={['design_canvas']}>
      <Stack
        screenOptions={{
          headerShown: false,
          animation: page(),
          contentStyle: { backgroundColor: color.bgPage },
        }}
      />
    </FeatureGate>
  );
}
