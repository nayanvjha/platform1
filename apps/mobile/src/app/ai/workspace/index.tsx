import { useLocalSearchParams } from 'expo-router';
import { FeatureGate } from '@/components/NotAvailable';
import { flowFromParam } from '@/components/ai-workspace/PhotoFlows';
import {
  WorkspaceHome,
  WorkspaceHomeownerOnly,
  WorkspaceStart,
} from '@/components/ai-workspace/WorkspaceScreens';
import { useAuth } from '@/lib/auth';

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
  const { state } = useAuth();
  const professional = state.kind === 'signed_in' && state.me.active_role === 'professional';
  return (
    <FeatureGate ids={['ai_workspace']}>
      {professional ? (
        <WorkspaceHomeownerOnly />
      ) : fresh || sample ? (
        <WorkspaceStart sample={sample ?? null} flow={flowFromParam(flow)} />
      ) : (
        <WorkspaceHome />
      )}
    </FeatureGate>
  );
}
