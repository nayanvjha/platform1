import { FeatureGate } from '@/components/NotAvailable';
import { ProjectsTabScreen } from '@/components/projects/ProjectsTabScreen';

/** SMC-16 (doc 19 section 3a.4): the homeowner's Projects tab, Homes and Boards, behind V3. */
export default function ProjectsTab() {
  return (
    <FeatureGate ids={['smc_nav_v3']}>
      <ProjectsTabScreen />
    </FeatureGate>
  );
}
