import { useLocalSearchParams } from 'expo-router';
import { StyleSlug } from '@tatva/contracts';
import { z } from 'zod';
import { FeatureGate } from '@/components/NotAvailable';
import { DesignerFlow } from '@/components/ai-workspace/DesignerFlow';
import { briefFromParam } from '@/components/ai-workspace/designer-model';

/**
 * AI-01 "Redesign my room": the five-step guided Tatva AI flow. Both `ai_workspace` and
 * `mvx_ai_designer_entry` must be on (a deep link with either off says "Not available").
 * `?resume=1` reopens the draft kept on the phone. `?brief=` (UX-04, the Home "Describe the room
 * you want" field) fills the step 4 sentence; it never runs Tatva AI by itself. `?home_project=`
 * (UX-05) adds the new design to that project. `?idea=` (FR-1) starts from an idea: its look is chosen, its
 * picture is not sent. `?look=` (AI-03) starts with a look from the gallery. `?moodboard=` (AI-07)
 * offers that moodboard's pictures as references. Signed out, the steps work with a sample room (FR-7).
 */
export default function DesignerRoute() {
  const { resume, brief, home_project, idea, look, moodboard } = useLocalSearchParams<{
    resume?: string;
    brief?: string;
    home_project?: string;
    idea?: string;
    look?: string;
    moodboard?: string;
  }>();
  return (
    <FeatureGate ids={['ai_workspace']}>
      <FeatureGate ids={['mvx_ai_designer_entry']}>
        <DesignerFlow
          resume={resume === '1'}
          brief={briefFromParam(brief)}
          ideaId={z.uuid().safeParse(idea).data ?? null}
          moodboardId={z.uuid().safeParse(moodboard).data ?? null}
          look={StyleSlug.safeParse(look).data ?? null}
          homeProject={z.uuid().safeParse(home_project).data ?? null}
        />
      </FeatureGate>
    </FeatureGate>
  );
}
