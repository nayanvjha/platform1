import {
  COMPARE_JOBS_MAX,
  HomeProjectJobList,
  QUOTE_WORDS as Q,
  type JobQuoteCompare,
} from '@tatva/contracts';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api, ApiError } from '@/lib/api';
import { useLoad } from '@/lib/design';
import { featureOn, useFeatures } from '@/lib/features';
import { useLocale } from '@/lib/i18n';
import { jobHref, projectHref } from '@/lib/project-routes';
import { quoteApi } from '@/lib/quotes';
import { color, size, space } from '@/theme';
import { Button } from '../Button';
import { Checkbox } from '../Choice';
import { StatusPill } from '../Display';
import { dateInWords } from '../project-record/milestone-copy';
import { PushedScreen } from '../PushedScreen';
import { ErrorState, OffPanel, Skeleton } from '../states/StateKit';
import { Text } from '../Text';
import { AmountRow } from './QuoteDocumentView';
import { QW } from './quote-copy';

const jobsOf = (id: string) =>
  api.request(`/home-projects/${encodeURIComponent(id)}/jobs`, {
    schema: HomeProjectJobList,
    screenId: 'PR-02',
  });

/**
 * INT-05 FR-7 (switch `mvx_quote_compare`): two or three quotes of one project, side by side in
 * words. Each figure after the first says how it differs from the first quote chosen. Nothing here
 * says which to take.
 */
export function QuoteCompareScreen({ projectId, first }: { projectId: string; first?: string }) {
  useLocale();
  const on = featureOn(useFeatures(), 'mvx_quote_compare');
  const jobs = useLoad(() => jobsOf(projectId), `qc-jobs:${projectId}`);
  // Only the quotes the reader was sent: a job they hold no seat on answers with nothing.
  const open = (jobs.data?.data ?? []).filter((j) => j.status !== 'cancelled');
  const [picked, setPicked] = useState<string[]>(first ? [first] : []);
  const chosen = picked.filter((id) => open.some((j) => j.id === id));
  const back = () => (router.canGoBack() ? router.back() : router.replace(projectHref(projectId)));
  if (!on)
    return (
      <PushedScreen title={QW.compareTitle} onBack={back}>
        <OffPanel onBack={back} />
      </PushedScreen>
    );
  const toggle = (id: string) =>
    setPicked(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);
  return (
    <PushedScreen title={QW.compareTitle} onBack={back}>
      {jobs.error && !jobs.data ? (
        <ErrorState title={QW.compareTitle} message={QW.loadFailed} onRetry={jobs.reload} />
      ) : !jobs.data ? (
        <Skeleton preset="lines" lines={6} />
      ) : open.length < 2 ? (
        <Text variant="body">{QW.compareNone}</Text>
      ) : (
        <>
          <View style={styles.pick}>
            <Text variant="body">{QW.comparePick}</Text>
            {open.map((j) => {
              const on = chosen.includes(j.id);
              const full = !on && chosen.length >= COMPARE_JOBS_MAX;
              return (
                <Checkbox
                  key={j.id}
                  label={j.professional_name ?? j.title}
                  description={j.professional_name ? j.title : undefined}
                  checked={on}
                  disabled={full}
                  reason={full ? QW.compareMax : undefined}
                  onChange={() => toggle(j.id)}
                />
              );
            })}
          </View>
          {chosen.length >= 2 ? (
            <Compared key={chosen.join()} projectId={projectId} ids={chosen} />
          ) : null}
        </>
      )}
    </PushedScreen>
  );
}

function Compared({ projectId, ids }: { projectId: string; ids: string[] }) {
  const { data, error, reload } = useLoad(
    () => quoteApi.compare(projectId, ids),
    `qc:${projectId}:${ids.join()}`,
  );
  // Trying again cannot help a reader whose quotes these are not.
  if (!data && error instanceof ApiError && (error.status === 403 || error.status === 404))
    return <Text variant="body">{QW.compareNotYours}</Text>;
  if (error && !data)
    return <ErrorState title={QW.compareTitle} message={QW.loadFailed} onRetry={reload} />;
  if (!data) return <Skeleton preset="lines" lines={8} />;
  return <CompareTable data={data} />;
}

/** Stacked cards: one per quote, then one per room. Every difference is written in words. */
export function CompareTable({ data }: { data: JobQuoteCompare }) {
  useLocale();
  return (
    <View style={styles.table} testID="quote-compare">
      {data.jobs.map((j, i) => (
        <View key={j.job_id} style={styles.card} testID={`compare-job-${i}`}>
          <Text variant="title3" accessibilityRole="header">
            {j.professional_name}
          </Text>
          <AmountRow
            label={QW.total}
            value={j.total.display}
            strong
            spoken={[`${QW.total}, ${j.total.display}`, j.difference].filter(Boolean).join(', ')}
          />
          <Text variant="small" tone="secondary">
            {j.difference ?? QW.compareFirst}
          </Text>
          <AmountRow label={Q.gst} value={j.tax.display} />
          <AmountRow label={QW.discount} value={j.discount.display} />
          {j.accepted ? (
            <StatusPill
              tone="success"
              icon="status-success"
              label={QW.acceptedWith(j.accepted.option)}
            />
          ) : j.expired ? (
            <StatusPill tone="warning" icon="status-attention" label={QW.expired} />
          ) : j.valid_until ? (
            <Text variant="small">{QW.validUntil(dateInWords(j.valid_until))}</Text>
          ) : null}
          {j.fee_options.length ? (
            <Text variant="small" tone="secondary">
              {QW.optionsExtra}
            </Text>
          ) : null}
          {j.fee_options.map((o, n) => (
            <AmountRow key={`${n}-${o.title}`} label={o.title} value={o.total.display} />
          ))}
          <Button
            label={QW.open}
            accessibilityLabel={QW.openNamed(j.professional_name)}
            variant="secondary"
            onPress={() => router.push(jobHref(j.job_id, ['estimate', j.version]))}
          />
        </View>
      ))}
      {data.rooms.map((r, i) => (
        <View key={`${r.room}-${i}`} style={styles.card} testID={`compare-room-${i}`}>
          <Text variant="title3" accessibilityRole="header">
            {r.room ?? QW.noRoom}
          </Text>
          {r.totals.map((t, n) => {
            const name = data.jobs[n]!.professional_name;
            const value = t?.display ?? QW.noRoomInQuote;
            const diff = r.differences[n] ?? null;
            return (
              <View key={data.jobs[n]!.job_id}>
                <AmountRow
                  label={name}
                  value={value}
                  spoken={[name, value, diff].filter(Boolean).join(', ')}
                />
                {diff ? (
                  <Text variant="caption" tone="secondary">
                    {diff}
                  </Text>
                ) : null}
              </View>
            );
          })}
        </View>
      ))}
      <Text variant="small" tone="secondary">
        {Q.record}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pick: { gap: space[8] },
  table: { gap: space[16], paddingTop: space[16] },
  card: {
    gap: space[8],
    paddingTop: space[16],
    borderTopWidth: size.hairline,
    borderTopColor: color.borderSubtle,
  },
});
