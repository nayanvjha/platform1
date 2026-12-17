import { useLocalSearchParams } from 'expo-router';
import { FeatureGate } from '@/components/NotAvailable';
import { flowFromParam } from '@/components/ai-workspace/PhotoFlows';
import { WorkspaceHome, WorkspaceStart } from '@/components/ai-workspace/WorkspaceScreens';

/**
 * ARD 04B AI Redesign home (D-ARD-01, 02-SCREEN-SPECS section 1): the member's designs and the
 * sample rooms; `?new=1` is a new design and `?sample=<file>` a new design from a sample room.
 * `&flow=<name>` starts a guided photo design (AHS-P06.6).
 */
export default function WorkspaceHomeRoute() {
  const {
    new: fresh,
    sample,
    flow,
  } = useLocalSearchParams<{
    new?: string;
    sample?: string;
    flow?: string;
  }>();
  return (
    <FeatureGate ids={['ai_workspace']}>
      {fresh || sample ? (
        <WorkspaceStart sample={sample ?? null} flow={flowFromParam(flow)} />
      ) : (
        <WorkspaceHome />
      )}
    </FeatureGate>
  );
}
