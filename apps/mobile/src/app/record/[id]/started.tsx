import { useLocalSearchParams } from 'expo-router';
import { JobStartedScreen } from '@/components/quotes/JobStartedScreen';

/** INT-06: the job has started (SCR-72). */
export default function StartedRoute() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  return <JobStartedScreen key={id} id={id} />;
}
