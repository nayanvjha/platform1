import { Pipeline, type ProfileCompleteness } from '@tatva/contracts';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ListRow } from '@/components/Display';
import { Text } from '@/components/Text';
import { useFeatures } from '@/lib/features';
import { useKeptCounts } from '@/lib/kept-counts';
import { completenessOn, fetchCompleteness, statusLine } from '@/lib/pro-completeness';
import { consultationWords, fetchPipeline, stageSummary } from '@/lib/pro-pipeline';
import { space } from '@/theme';

/** Numbers only; who is waiting and what they wrote stay with the server. */
const Counts = Pipeline.pick({ reply_due: true, counts: true });

/**
 * HZ-10 FR-5: Today on the professional Home (behind `mvx_pro_pipeline`): replies due, upcoming
 * consultations, the pipeline by stage and what the profile still needs. A read that fails leaves
 * the plain way into Leads; it never blanks Home.
 */
export function PipelineToday({ held }: { held?: number }) {
  const checklist = completenessOn(useFeatures());
  const [data, setData] = useState<Pipeline | null>(null);
  const [failed, setFailed] = useState(false);
  const { kept, keep } = useKeptCounts('pro-lead-counts', Counts);
  const [profile, setProfile] = useState<ProfileCompleteness | null>(null);

  useFocusEffect(
    useCallback(() => {
      fetchPipeline()
        .then((p) => {
          setData(p);
          keep({ reply_due: p.reply_due, counts: p.counts });
        })
        .catch(() => setFailed(true));
      if (checklist)
        fetchCompleteness()
          .then(setProfile)
          .catch(() => undefined);
    }, [checklist, keep]),
  );

  const upcoming = (data?.leads ?? [])
    .filter((l) => l.consultation)
    .sort((a, b) => a.consultation!.date.localeCompare(b.consultation!.date))
    .slice(0, 3);
  // A read that failed says nothing about today, so the kept numbers go too.
  const counts = data ?? (failed ? null : kept);
  const missing = profile?.missing ?? [];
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
          counts
            ? [
                counts.reply_due > 0
                  ? `${counts.reply_due} ${counts.reply_due === 1 ? 'reply' : 'replies'} due`
                  : 'No replies due',
                stageSummary(counts),
              ]
                .filter(Boolean)
                .join('. ')
            : // Blank for the moment the phone looks for last visit's numbers, so no line comes and goes.
              kept === undefined && held && !failed
              ? ' '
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
      {profile && missing[0] ? (
        // Not "Finish your profile": that block on Home lists other items, and these hide the profile.
        <ListRow
          title={statusLine(profile).title}
          supporting={
            missing.length === 1
              ? missing[0].label
              : `${missing[0].label}, and ${missing.length - 1} more`
          }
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
