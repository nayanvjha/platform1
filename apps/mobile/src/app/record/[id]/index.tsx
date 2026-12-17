import { useLocalSearchParams } from 'expo-router';
import { ProjectHomeScreen } from '@/components/project-record/ProjectHomeScreen';

/** PR-01 Project home (PR-1): cards, Home rows and the NTF-71 to NTF-76 notices land here. */
export default function RecordHome() {
  const { id, tab } = useLocalSearchParams<{ id: string; tab?: string }>();
  return (
    <ProjectHomeScreen
      key={`${String(id)}:${tab ?? ''}`}
      id={String(id ?? '')}
      initialTab={tab === 'files' ? 'files' : 'estimate'}
    />
  );
}
