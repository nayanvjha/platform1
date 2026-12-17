import { Icon } from '@tatva/icons/native';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { askedFor, loadAiRuns, type RunsLoad } from '@/lib/ai';
import { useReloadOnReturn } from '@/lib/reload-on-return';
import { color, size, space } from '@/theme';
import { Skeleton } from '../States';
import { Text } from '../Text';
import { RECENT } from './copy';
import { RunRow } from './RunRow';

/** How many the hub shows; the rest are one tap away in "My Tatva AI designs". */
const SHOWN = 3;

/**
 * 044 to 046: the last few things Tatva AI made or is making, newest first, on the Tatva AI page.
 * Offline it is the copy from the last good read. A read that failed with no copy draws nothing:
 * the way to all of them is still under it. `jobsAbove` is false while there is nothing to start on
 * the page (a professional, or Tatva AI paused): "Pick a job above" would point at nothing.
 */
export function RecentRuns({ jobsAbove }: { jobsAbove: boolean }) {
  const [load, setLoad] = useState<RunsLoad>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    void loadAiRuns().then((next) => active && setLoad(next));
    return () => {
      active = false;
    };
  }, [attempt]);
  useReloadOnReturn(useCallback(() => setAttempt((a) => a + 1), []));

  if (load.kind === 'failed') return null;
  const runs = load.kind === 'ready' ? load.runs.filter(askedFor) : [];
  if (load.kind === 'ready' && runs.length === 0 && !jobsAbove) return null;
  return (
    <View style={styles.block} testID="ai-recent-runs">
      <Text variant="title3" accessibilityRole="header">
        {RECENT.title}
      </Text>
      {load.kind === 'loading' ? <Skeleton preset="row" /> : null}
      {load.kind === 'ready' && runs.length === 0 ? (
        <View style={styles.empty}>
          <Icon name="ai" size={size.iconMd} color={color.textSecondary} />
          <Text variant="small" tone="secondary">
            {RECENT.none}
          </Text>
        </View>
      ) : null}
      {load.kind === 'ready' && runs.length > 0 ? (
        <View>
          {runs.slice(0, SHOWN).map((run) => (
            <RunRow key={run.id} run={run} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: space[8] },
  empty: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    padding: space[16],
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
  },
});
