import { useLocalSearchParams } from 'expo-router';
import { ActivityScreen } from '@/components/project-record/ActivityScreen';

/** Design parity P2.4 (screens 026, 028): the job's activity, both seats. */
export default function RecordActivity() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ActivityScreen key={String(id)} id={String(id ?? '')} />;
}
