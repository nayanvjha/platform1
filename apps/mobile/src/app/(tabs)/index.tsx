import { useLocalSearchParams } from 'expo-router';
import { DiscoverView } from '@/components/discovery/DiscoverView';
import { ShellRedirect } from '@/components/nav/ShellRedirect';
import { useAuth } from '@/lib/auth';
import { useNavV3 } from '@/lib/nav-v3';

/**
 * "/": H-30 Discover. With navigation V3 (SMC-16, doc 19 sections 3a.9 and 3a.10) it is no longer a
 * tab: a member goes Home, and a guest, or any old link with a trade or an area, goes to
 * Community's Professionals with both kept.
 */
export default function DiscoverTab() {
  const v3 = useNavV3();
  const { state } = useAuth();
  const { category, area } = useLocalSearchParams<{ category?: string; area?: string }>();
  if (!v3) return <DiscoverView />;
  const member = state.kind === 'signed_in' && state.me.active_role !== null;
  if (member && !category && !area) return <ShellRedirect to="home" />;
  return <ShellRedirect to="community" segment="professionals" category={category} area={area} />;
}
