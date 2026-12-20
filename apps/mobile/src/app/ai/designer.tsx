import { useLocalSearchParams } from 'expo-router';
import { FeatureGate } from '@/components/NotAvailable';
import { DesignerFlow } from '@/components/ai-workspace/DesignerFlow';
import { briefFromParam } from '@/components/ai-workspace/designer-model';

/**
 * AI-01 "Redesign my room": the five-step guided Tatva AI flow. Both `ai_workspace` and
 * `mvx_ai_designer_entry` must be on (a deep link with either off says "Not available").
 * `?resume=1` reopens the draft kept on the phone. `?brief=` (UX-04, the Home "Describe the room
 * you want" field) fills the step 4 sentence; it never runs Tatva AI by itself.
 */
export default function DesignerRoute() {
  const { resume, brief } = useLocalSearchParams<{ resume?: string; brief?: string }>();
  return (
    <FeatureGate ids={['ai_workspace']}>
      <FeatureGate ids={['mvx_ai_designer_entry']}>
        <DesignerFlow resume={resume === '1'} brief={briefFromParam(brief)} />
      </FeatureGate>
    </FeatureGate>
  );
}
