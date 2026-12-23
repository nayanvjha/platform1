import {
  AI_USAGE_COPY as C,
  AiMemberUsage,
  allowanceLine,
  usageLine,
  type AiAllowanceEntry,
} from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Divider, ListRow } from '@/components/Display';
import { PushedScreen } from '@/components/PushedScreen';
import { Banner, Skeleton } from '@/components/States';
import { Text } from '@/components/Text';
import { aiApi, useAiAllowance } from '@/lib/ai';
import { formatDay, noticeTime } from '@/lib/dates';
import { readCache, writeCache } from '@/lib/offline-cache';
import { color, size, space } from '@/theme';

const CACHE = 'ai-usage';
type Usage = { kind: 'ready'; usage: AiMemberUsage } | { kind: 'failed' } | null;

/**
 * AI-10 (SCR-37, `mvx_ai_allowance`): what is left, when more frees up, and what each recent run
 * used. Offline it shows the last good copy with its time. Counts only; no price is ever shown.
 */
export function AiUsageScreen() {
  const allowance = useAiAllowance(true);
  const [usage, setUsage] = useState<Usage>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    aiApi.usage().then(
      (u) => {
        writeCache(CACHE, u);
        if (live) setUsage({ kind: 'ready', usage: u });
      },
      async () => {
        const copy = await readCache(CACHE, AiMemberUsage, Date.now());
        if (live) setUsage(copy ? { kind: 'ready', usage: copy.value } : { kind: 'failed' });
      },
    );
    return () => {
      live = false;
    };
  }, [tick]);
  const { reload } = allowance;
  const retry = useCallback(() => {
    setUsage(null);
    setTick((n) => n + 1);
    reload();
  }, [reload]);

  const load = allowance.load;
  const entries: AiAllowanceEntry[] = load?.kind === 'ready' ? load.allowance.capabilities : [];
  const failed = load?.kind === 'failed' || usage?.kind === 'failed';
  return (
    <PushedScreen title={C.title}>
      {failed ? (
        <Banner
          tone="danger"
          title={C.loadFailed}
          action={
            <Button
              label={C.retry}
              variant="secondary"
              size="sm"
              fullWidth={false}
              onPress={retry}
            />
          }
        />
      ) : null}
      {load === null ? <Skeleton lines={2} /> : null}
      {load?.kind === 'ready' && entries.length === 0 ? (
        <Text variant="body">{C.noLimit}</Text>
      ) : null}
      {entries.map((e) => {
        const low = e.remaining <= e.warn_at;
        return (
          <View
            key={e.capability}
            style={styles.row}
            accessible
            accessibilityLabel={allowanceLine(e, formatDay(e.next_free_at))}
            testID={`usage-${e.capability}`}
          >
            {low ? <Icon name="score" size={size.iconMd} color={color.warningText} /> : null}
            <Text variant="body" style={low ? styles.low : styles.flex}>
              {allowanceLine(e, formatDay(e.next_free_at))}
            </Text>
          </View>
        );
      })}
      {load?.kind === 'ready' && load.savedAt ? (
        <Text variant="caption" tone="secondary">
          {C.lastUpdated(noticeTime(load.savedAt))}
        </Text>
      ) : null}
      {entries.some((e) => e.remaining === 0) ? (
        <Button
          label={C.savedDesigns}
          variant="secondary"
          onPress={() => router.push('/ai/history')}
        />
      ) : null}

      <Divider />
      <Text variant="label" accessibilityRole="header">
        {C.recent}
      </Text>
      {usage === null ? <Skeleton lines={3} /> : null}
      {usage?.kind === 'ready' && usage.usage.runs.length === 0 ? (
        <Text variant="body" tone="secondary">
          {C.empty}
        </Text>
      ) : null}
      {usage?.kind === 'ready'
        ? usage.usage.runs.map((r) => (
            <ListRow
              key={r.run_id}
              title={C.kinds[r.capability]}
              supporting={`${usageLine(r)}. ${noticeTime(r.at)}`}
              testID={`usage-run-${r.run_id}`}
            />
          ))
        : null}

      <Divider />
      <Text variant="label" accessibilityRole="header">
        {C.how}
      </Text>
      {C.howLines.map((l) => (
        <Text key={l} variant="body" tone="secondary">
          {l}
        </Text>
      ))}
    </PushedScreen>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[8],
    minHeight: size.target,
  },
  flex: { flexShrink: 1 },
  low: { flexShrink: 1, color: color.warningText },
});
