import type { Pipeline, ProfileCompleteness } from '@tatva/contracts';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ListRow } from '@/components/Display';
import { Text } from '@/components/Text';
import { useFeatures } from '@/lib/features';
import { completenessOn, fetchCompleteness } from '@/lib/pro-completeness';
import { consultationWords, fetchPipeline, stageSummary } from '@/lib/pro-pipeline';
import { space } from '@/theme';

/**
 * HZ-10 FR-5: Today on the professional Home (behind `mvx_pro_pipeline`): replies due, upcoming
 * consultations, the pipeline by stage and what the profile still needs. A read that fails leaves
 * the plain way into Leads; it never blanks Home.
 */
export function PipelineToday({ held }: { held?: number }) {
  const checklist = completenessOn(useFeatures());
  const [data, setData] = useState<Pipeline | null>(null);
  const [failed, setFailed] = useState(false);
  const [profile, setProfile] = useState<ProfileCompleteness | null>(null);

  useFocusEffect(
    useCallback(() => {
      fetchPipeline()
        .then(setData)
        .catch(() => setFailed(true));
      if (checklist)
        fetchCompleteness()
          .then(setProfile)
          .catch(() => undefined);
    }, [checklist]),
  );

  const upcoming = (data?.leads ?? [])
    .filter((l) => l.consultation)
    .sort((a, b) => a.consultation!.date.localeCompare(b.consultation!.date))
    .slice(0, 3);
  const missing = profile?.missing.length ?? 0;
  const reviews = data?.review_requests_due ?? 0;

  return (
    // `held`: last visit's height, so the first answer does not push Home down (QA-06).
    <View style={[styles.column, { minHeight: data || failed ? undefined : held }]}>
      <Text variant="label" accessibilityRole="header">
        Today
      </Text>
      <ListRow
        title="Leads"
        supporting={
          data
            ? [
                data.reply_due > 0
                  ? `${data.reply_due} ${data.reply_due === 1 ? 'reply' : 'replies'} due`
                  : 'No replies due',
                stageSummary(data),
              ]
                .filter(Boolean)
                .join('. ')
            : 'Your requests by stage, with who is waiting for a reply.'
        }
        onPress={() => router.push('/pro/pipeline')}
      />
      {upcoming.map((l) => (
        <ListRow
          key={l.conversation_id}
          title={`Consultation with ${l.homeowner_first_name ?? 'a client'}`}
          supporting={consultationWords(l.consultation!)}
          onPress={() => router.push(`/messages/${l.conversation_id}`)}
        />
      ))}
      {missing > 0 ? (
        <ListRow
          title="Finish your profile"
          supporting={`${missing} ${missing === 1 ? 'thing' : 'things'} missing`}
          onPress={() => router.push('/pro/completeness')}
        />
      ) : null}
      {reviews > 0 ? (
        <ListRow
          title="Ask for reviews"
          supporting={`${reviews} finished ${reviews === 1 ? 'job has' : 'jobs have'} no review request`}
          onPress={() => router.push('/record')}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ column: { gap: space[8], paddingHorizontal: space[16] } });
