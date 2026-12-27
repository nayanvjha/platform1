import { router } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { useAuth } from '@/lib/auth';
import { useFeatures } from '@/lib/features';
import { CONSULT_COPY as C, consultationOn } from '@/lib/consultation';
import { projectContextOn, warmOwnProject } from '@/lib/project-context';
import { space } from '@/theme';
import { Button } from '../Button';

/**
 * HZ-09: "Request a consultation" on a professional's profile: what pressing it does, or null when
 * it is not offered. Opens the structured request, for a
 * guest too: sign-in comes at Send and the answers are kept. Not shown on the professional's own
 * profile, where contact is not possible (a block, or the wait after a decline), or while
 * `mvx_consultation` is off (the plain Message button stays).
 */
export function useRequestConsultation(slug: string, hidden: boolean): (() => void) | null {
  const features = useFeatures();
  const on = consultationOn(features);
  const signedIn = useAuth().state.kind === 'signed_in';
  // The member's project is read while they read the profile, so the request opens filled in.
  const warm = on && !hidden && signedIn && projectContextOn(features);
  useEffect(() => {
    if (warm) void warmOwnProject();
  }, [warm]);
  if (!on || hidden) return null;
  return () => router.push({ pathname: '/messages/consultation/[slug]', params: { slug } });
}

/** The same as a button in the page; the profile itself has it in the sticky bar (HZ-07 FR-3). */
export function RequestConsultation({ slug, hidden }: { slug: string; hidden: boolean }) {
  const onPress = useRequestConsultation(slug, hidden);
  if (!onPress) return null;
  return (
    <View style={styles.root}>
      <Button
        label={C.action}
        variant="primary"
        icon="messages"
        onPress={onPress}
        testID="request-consultation"
      />
    </View>
  );
}

const styles = StyleSheet.create({ root: { paddingVertical: space[8] } });
