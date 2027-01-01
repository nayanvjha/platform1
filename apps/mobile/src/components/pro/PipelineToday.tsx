import { Pipeline, type ProfileCompleteness } from '@tatva/contracts';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ListRow } from '@/components/Display';
import { Text } from '@/components/Text';
import { useFeatures } from '@/lib/features';
import { useKeptCounts } from '@/lib/kept-counts';
import { completenessOn, fetchCompleteness, needWords } from '@/lib/pro-completeness';
import { consultationWords, fetchPipeline, stageSummary } from '@/lib/pro-pipeline';
import { space } from '@/theme';
import { t } from '@/lib/t';
import { useLocale } from '@/lib/i18n';

/** Numbers only; who is waiting and what they wrote stay with the server. */
const Counts = Pipeline.pick({ reply_due: true, counts: true });

/**
 * HZ-10 FR-5: Today on the professional Home (behind `mvx_pro_pipeline`): replies due, upcoming
 * consultations, the pipeline by stage and what the profile still needs. A read that fails leaves
 * the plain way into Leads; it never blanks Home.
 */
export function PipelineToday({ held }: { held?: number }) {
  useLocale();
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
        {t('home.pro.today')}
      </Text>
      <ListRow
        title={t('home.pro.leads')}
        supporting={
          counts
            ? [
                counts.reply_due > 0
                  ? t(counts.reply_due === 1 ? 'home.pro.replies_one' : 'home.pro.replies_many', {
                      n: counts.reply_due,
                    })
                  : t('home.pro.replies_none'),
                stageSummary(counts),
              ]
                .filter(Boolean)
                .join('. ')
            : // Blank for the moment the phone looks for last visit's numbers, so no line comes and goes.
              kept === undefined && held && !failed
              ? ' '
              : t('home.pro.leads_line')
        }
        onPress={() => router.push('/pro/pipeline')}
      />
      {upcoming.map((l) => (
        <ListRow
          key={l.conversation_id}
          title={t('home.pro.consultation', {
            name: l.homeowner_first_name ?? t('home.pro.a_client'),
          })}
          supporting={consultationWords(l.consultation!).replace(
            l.consultation!.part,
            t(`home.pro.part.${l.consultation!.part}`),
          )}
          onPress={() => router.push(`/messages/${l.conversation_id}`)}
        />
      ))}
      {profile && missing[0] ? (
        // Not "Finish your profile": that block on Home lists other items, and these hide the profile.
        <ListRow
          title={t(missing.length === 1 ? 'home.pro.hidden_one' : 'home.pro.hidden_many', {
            n: missing.length,
          })}
          supporting={
            missing.length === 1
              ? needWords(missing[0])
              : t('home.pro.and_more', {
                  first: needWords(missing[0]),
                  n: missing.length - 1,
                })
          }
          onPress={() => router.push('/pro/completeness')}
        />
      ) : null}
      {reviews > 0 ? (
        <ListRow
          title={t('home.pro.reviews')}
          supporting={t(reviews === 1 ? 'home.pro.reviews_one' : 'home.pro.reviews_many', {
            n: reviews,
          })}
          onPress={() => router.push('/record')}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ column: { gap: space[8], paddingHorizontal: space[16] } });
