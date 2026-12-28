import type { PlanExportListItem } from '@tatva/contracts';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Text } from '@/components/Text';
import { formatDay, formatTime } from '@/lib/dates';
import { useLoad } from '@/lib/design';
import { plansApi } from '@/lib/plans';
import { space } from '@/theme';
import { PLAN_APP } from './copy';

/**
 * PS-04 (AC-9): the drawing files made from this plan that are still kept, each saying whether it
 * matches the plan as saved now. Read again when the page is returned to and when the plan has a
 * new version. Nothing is drawn when there is no file, or while drawing files are switched off.
 */
export function PlanFiles({
  planId,
  version,
  paused,
}: {
  planId: string;
  version: number;
  paused: boolean;
}) {
  const { data, reload } = useLoad(() => plansApi.files(planId), `plan-files:${planId}:${version}`);
  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focused.current) reload();
      focused.current = true;
    }, [reload]),
  );
  const [opening, setOpening] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  // Opened without a connection: the list was never read, so the page says why instead of leaving a gap.
  if (!data && paused)
    return (
      <View style={styles.files} testID="plan-files-offline">
        <Text variant="title3" accessibilityRole="header">
          {PLAN_APP.files.title}
        </Text>
        <Text variant="caption" tone="secondary">
          {PLAN_APP.files.listOffline}
        </Text>
      </View>
    );
  if (!data?.items.length) return null;

  async function open(item: PlanExportListItem) {
    setOpening(item.id);
    setFailed(null);
    try {
      const { url } = await plansApi.file(planId, item.id);
      if (!url) throw new Error('no link');
      await Linking.openURL(url);
    } catch {
      setFailed(item.id);
    } finally {
      setOpening(null);
    }
  }

  return (
    <View style={styles.files} testID="plan-files">
      <Text variant="title3" accessibilityRole="header">
        {PLAN_APP.files.title}
      </Text>
      <Text variant="caption" tone="secondary">
        {PLAN_APP.files.kept}
      </Text>
      {data.items.map((f) => (
        <View key={f.id} style={styles.file} testID={`plan-file-${f.id}`}>
          <Text variant="label">{f.file_name}</Text>
          {f.matches !== null ? (
            <Text variant="caption">
              {f.matches ? PLAN_APP.files.matches : PLAN_APP.files.earlier(f.version)}
            </Text>
          ) : null}
          <Text variant="caption" tone="secondary">
            {PLAN_APP.files.made(`${formatDay(f.created_at)}, ${formatTime(f.created_at)}`)}
          </Text>
          <Button
            label={PLAN_APP.files.open}
            accessibilityLabel={PLAN_APP.files.openNamed(f.file_name)}
            variant="secondary"
            fullWidth={false}
            disabled={paused || opening !== null}
            reason={paused ? PLAN_APP.files.offline : undefined}
            onPress={() => void open(f)}
          />
          {failed === f.id ? (
            <Text variant="small" tone="secondary" accessibilityLiveRegion="polite">
              {PLAN_APP.files.failed}
            </Text>
          ) : null}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  files: { gap: space[8] },
  file: { gap: space[4], paddingVertical: space[8] },
});
