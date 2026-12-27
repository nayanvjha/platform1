import { QUOTE_BUILDER_WORDS as B, QUOTE_WORDS as Q } from '@tatva/contracts';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { formatDay, formatTime } from '@/lib/dates';
import { useLoad } from '@/lib/design';
import { featureOn, useFeatures } from '@/lib/features';
import { jobHref } from '@/lib/project-routes';
import { proQuoteApi } from '@/lib/quotes';
import { color, space } from '@/theme';
import { Button } from '../Button';
import { dateInWords } from '../project-record/milestone-copy';
import { PushedScreen } from '../PushedScreen';
import { DeniedPanel, ErrorState, Skeleton } from '../states/StateKit';
import { Text } from '../Text';

/** INT-05 FR-5 (switch `quotation_studio`): the professional's quotes, with what happened to each. */
export function ProQuotesScreen() {
  const on = featureOn(useFeatures(), 'quotation_studio');
  const back = () => (router.canGoBack() ? router.back() : router.replace('/account'));
  return (
    <PushedScreen title={B.list} onBack={back}>
      {on ? <List /> : <DeniedPanel onBack={back} />}
    </PushedScreen>
  );
}

function List() {
  const { data, error, reload } = useLoad(() => proQuoteApi.list(), 'pro-quotes');
  return (
    <>
      <View style={styles.top}>
        <Button
          label={B.details}
          variant="secondary"
          onPress={() => router.push('/pro/quotes/details')}
        />
        <Button
          label={B.rates}
          variant="secondary"
          onPress={() => router.push('/pro/quotes/rates')}
        />
      </View>
      {error && !data ? (
        <ErrorState title={B.list} message={Q.loadFailed} onRetry={reload} />
      ) : !data ? (
        <Skeleton preset="lines" lines={6} />
      ) : (
        <>
          {data.items.length === 0 ? <Text variant="body">{B.listEmpty}</Text> : null}
          {data.items.map((q) => {
            const lines = [
              q.fee_options ? Q.plusFee : null,
              Q.number(q.quote_number, q.version),
              q.status === 'draft'
                ? null
                : `${B.viewed(q.view_count)}${
                    q.last_viewed_at
                      ? `, last on ${formatDay(q.last_viewed_at)}, ${formatTime(q.last_viewed_at)}`
                      : ''
                  }`,
              q.valid_until ? Q.validUntil(dateInWords(q.valid_until)) : null,
              q.indicated_option && q.status === 'sent' ? B.indicated(q.indicated_option) : null,
              q.decline_reason ? B.declined(q.decline_reason) : null,
            ].filter((x): x is string => x !== null);
            const head = `${q.client_name}, ${q.job_title}`;
            const state = `${q.total.display}. ${B.status[q.status]}`;
            return (
              <Pressable
                key={q.job_id}
                accessibilityRole="button"
                accessibilityLabel={[head, state, ...lines].join('. ')}
                onPress={() =>
                  router.push(
                    q.status === 'draft'
                      ? jobHref(q.job_id, ['edit'])
                      : jobHref(q.job_id, ['estimate', q.version]),
                  )
                }
                style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              >
                <Text variant="label">{head}</Text>
                <Text variant="body">{state}</Text>
                {lines.map((l) => (
                  <Text key={l} variant="small" tone="secondary">
                    {l}
                  </Text>
                ))}
              </Pressable>
            );
          })}
          {data.to_start.length > 0 ? (
            <View style={styles.top}>
              <Text variant="title3" accessibilityRole="header">
                {B.start}
              </Text>
              <Text variant="small" tone="secondary">
                {B.startHelp}
              </Text>
              {data.to_start.map((j) => (
                <Button
                  key={j.job_id}
                  label={`${j.client_name}, ${j.job_title}`}
                  variant="secondary"
                  onPress={() => router.push(jobHref(j.job_id, ['edit']))}
                />
              ))}
            </View>
          ) : null}
        </>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  top: { gap: space[8], marginBottom: space[16] },
  row: {
    gap: space[4],
    minHeight: space[48],
    paddingVertical: space[12],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.borderSubtle,
  },
  pressed: { backgroundColor: color.bgSubtle },
});
