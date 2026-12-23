import { Redirect, useLocalSearchParams } from 'expo-router';
import { z } from 'zod';
import { designerOn } from '@/components/ai-workspace/designer-model';
import { AssistantScreen } from '@/components/design/assistant/AssistantScreen';
import { useFeatures } from '@/lib/features';

/**
 * DS-06 the design assistant, "Talk it through" from the editor (TB-9, D-TB-82). AI-01 (FR-6): a link
 * without a real room design opens "Redesign my room" while the guided flow is on. With one, the
 * assistant stays: it is the only chat for a measured room, which the photo flow does not replace.
 */
export default function DesignAssistantRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const features = useFeatures();
  if (designerOn(features) && !z.uuid().safeParse(id).success)
    return <Redirect href="/ai/designer" />;
  return <AssistantScreen id={String(id)} />;
}
