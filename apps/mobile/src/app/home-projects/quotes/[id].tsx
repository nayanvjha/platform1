import { useLocalSearchParams } from 'expo-router';
import { QuoteCompareScreen } from '@/components/quotes/QuoteCompareScreen';

/** INT-05: compare the quotes of one project (`?job=` starts with one chosen). */
export default function QuotesRoute() {
  const { id = '', job } = useLocalSearchParams<{ id: string; job?: string }>();
  return <QuoteCompareScreen key={`${id}:${job ?? ''}`} projectId={id} first={job} />;
}
