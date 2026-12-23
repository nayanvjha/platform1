import { RoomType, StyleSlug } from '@tatva/contracts';
import { useLocalSearchParams } from 'expo-router';
import { TemplatesScreen } from '@/components/canvas/TemplatesScreen';
import { NotAvailableScreen } from '@/components/NotAvailable';
import { featureOn, useFeatures } from '@/lib/features';

/**
 * SMC-06: the template gallery. `project` is the home project it goes into; `room` and `style` are the
 * answers of the starting brief (MB-02), so the list opens already narrowed.
 */
export default function TemplatesRoute() {
  const q = useLocalSearchParams<{
    project?: string;
    room?: string;
    style?: string;
    colours?: string;
  }>();
  const features = useFeatures();
  if (!featureOn(features, 'smc_phone_boards') || !featureOn(features, 'smc_templates'))
    return <NotAvailableScreen />;
  const room = RoomType.safeParse(q.room).data;
  const style = StyleSlug.safeParse(q.style).data;
  const brief =
    room || style
      ? {
          ...(room ? { room } : {}),
          ...(style ? { style } : {}),
          ...(q.colours === 'none' ? { palette: [] } : {}),
        }
      : undefined;
  return <TemplatesScreen projectId={q.project ?? null} brief={brief} />;
}
