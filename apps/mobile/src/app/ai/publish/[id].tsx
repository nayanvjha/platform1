import { useLocalSearchParams } from 'expo-router';
import { PublishConceptScreen } from '@/components/publications/PublishConceptScreen';

/** PT-08 FR-1: publish a Tatva AI picture (switches off; legal gate CQ-05, CQ-07). */
export default function PublishConceptRoute() {
  const { id = '', project = '' } = useLocalSearchParams<{ id: string; project: string }>();
  return <PublishConceptScreen id={id} projectId={project} />;
}
