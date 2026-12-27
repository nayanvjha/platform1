import { Redirect, useLocalSearchParams } from 'expo-router';
import { LatestQuote } from '@/components/project-record/LatestQuote';
import { EstimateScreen } from '@/components/project-record/EstimateScreen';

/** PR-02 Estimate, one version (PR-1), or `latest`: the newest one, for a notice about a quote. */
export default function RecordEstimate() {
  const { id, v } = useLocalSearchParams<{ id: string; v: string }>();
  if (id && v === 'latest') return <LatestQuote id={String(id)} />;
  const version = Number(v);
  if (!id || !Number.isInteger(version) || version < 1) return <Redirect href={'/messages'} />;
  return <EstimateScreen key={`${id}:${version}`} id={String(id)} version={version} />;
}
