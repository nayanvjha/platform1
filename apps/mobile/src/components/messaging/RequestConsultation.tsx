import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useFeatures } from '@/lib/features';
import { CONSULT_COPY as C, consultationOn } from '@/lib/consultation';
import { space } from '@/theme';
import { Button } from '../Button';

/**
 * HZ-09: "Request a consultation" on a professional's profile. Opens the structured request. Not
 * shown for the professional's own profile or while `mvx_consultation` is off (the plain Message
 * button stays).
 */
export function RequestConsultation({ slug, own }: { slug: string; own: boolean }) {
  const on = consultationOn(useFeatures());
  if (!on || own) return null;
  return (
    <View style={styles.root}>
      <Button
        label={C.action}
        variant="primary"
        icon="messages"
        onPress={() => router.push({ pathname: '/messages/consultation/[slug]', params: { slug } })}
        testID="request-consultation"
      />
    </View>
  );
}

const styles = StyleSheet.create({ root: { paddingVertical: space[8] } });
