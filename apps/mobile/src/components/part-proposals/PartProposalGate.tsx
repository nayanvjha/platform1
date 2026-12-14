import type { ReactNode } from 'react';
import { useFeaturesLoaded } from '@/lib/features';
import { usePartProposalAccess } from '@/lib/part-proposals';
import { NotAvailableScreen } from '../NotAvailable';

/**
 * AHS-P08.4: the proposal review route opens only while Tatva AI part proposals are on
 * (`part_model_ai` and `part_model`). Nothing until the features answer, then the screen or "Not
 * available". Fails closed: an unreadable answer or an API that does not know a switch reads off.
 */
export function PartProposalGate({ children }: { children: ReactNode }) {
  const loaded = useFeaturesLoaded();
  const { read } = usePartProposalAccess();
  if (!loaded) return null;
  if (!read) return <NotAvailableScreen />;
  return <>{children}</>;
}
