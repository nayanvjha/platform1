import type { SpatialExplainResult, SpatialFinding, SpatialIndex } from '@tatva/contracts';
import { SPATIAL_BAND_LABELS, SPATIAL_PILLAR_LABELS } from '@tatva/contracts';
import { recommendationsForIndex, selectFindings } from '@tatva/design';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Banner } from '@/components/States';
import { Text } from '@/components/Text';
import { useLoad } from '@/lib/design';
import { featureOn, useFeatures } from '@/lib/features';
import { explainFinding } from '@/lib/plan-assistant';
import { plansApi } from '@/lib/plans';
import { color, radius, space } from '@/theme';
import { SPATIAL_APP } from './copy';

/**
 * SI (mobile): the read-only Spatial Intelligence panel for the phone plan viewer. It fetches the
 * server-computed index (which uses the project's city), then derives the findings and
 * recommendations on-device with the deterministic `@tatva/design` engine. Read-only: no overlay,
 * rescore, PDF or capture here; "Explain" asks the server to put one finding in plain words. The index is an estimate and is
 * never shown as a professional assessment (the caveat is fixed). Each part shows only when its
 * feature flag is on.
 */
export function SpatialPanel({ planId }: { planId: string }) {
  const features = useFeatures();
  const { data: index, error } = useLoad<SpatialIndex>(
    () => plansApi.spatialIndex(planId),
    `spatial:${planId}`,
  );

  const findings = useMemo(
    () => (index && featureOn(features, 'spatial_findings') ? selectFindings(index) : []),
    [index, features],
  );
  const recommendations = useMemo(
    () =>
      index && featureOn(features, 'spatial_recommendations') ? recommendationsForIndex(index) : [],
    [index, features],
  );

  if (error) {
    return <Banner tone="warning" title="Could not load the Spatial score." />;
  }
  if (!index) {
    return (
      <Text variant="bodyLg" tone="secondary">
        Working out the score…
      </Text>
    );
  }

  const assessed = index.pillars.filter((p) => p.status === 'assessed');
  const pending = index.pillars.filter((p) => p.status === 'pending');

  return (
    <View style={styles.list} testID="spatial-panel">
      <View style={styles.header}>
        <Text variant="display">
          {index.overall === null ? 'Not scored' : index.overall.toFixed(1)}
        </Text>
        <View style={styles.headerText}>
          <Text variant="title3">
            {index.band ? SPATIAL_BAND_LABELS[index.band] : 'Not enough to score yet'}
          </Text>
          <Text variant="small" tone="tertiary">
            Estimated from the plan. Not a professional assessment.
          </Text>
        </View>
      </View>

      {assessed.map((p) => (
        <View key={p.key} style={styles.row}>
          <View style={styles.rowTop}>
            <Text variant="label">{SPATIAL_PILLAR_LABELS[p.key]}</Text>
            <Text variant="label" tone="secondary">
              {(p.value ?? 0).toFixed(1)}
            </Text>
          </View>
          <Text variant="small" tone="tertiary">
            {p.method} · {p.confidence}
          </Text>
          <Text variant="bodyLg">{p.reason}</Text>
        </View>
      ))}

      {featureOn(features, 'spatial_findings') && findings.length > 0 ? (
        <View style={styles.group} testID="spatial-findings">
          <Text variant="title3">What stands out</Text>
          {findings.map((f) => (
            <Finding key={f.id} planId={planId} finding={f} />
          ))}
        </View>
      ) : null}

      {featureOn(features, 'spatial_recommendations') && recommendations.length > 0 ? (
        <View style={styles.group} testID="spatial-recommendations">
          <Text variant="title3">What you could change</Text>
          <Text variant="small" tone="tertiary">
            {SPATIAL_APP.fixes}
          </Text>
          {recommendations.map((r) => (
            <Text key={r.id} variant="bodyLg">
              • {r.title}
              {r.needsProfessionalReview ? ' (needs a professional)' : ''}
            </Text>
          ))}
        </View>
      ) : null}

      {pending.length > 0 ? (
        <View style={styles.group}>
          <Text variant="label" tone="secondary">
            Not yet assessed
          </Text>
          {pending.map((p) => (
            <Text key={p.key} variant="small" tone="tertiary">
              {SPATIAL_PILLAR_LABELS[p.key]}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** One finding, its reason, and "Explain in plain words" (it says who worded the answer). */
function Finding({ planId, finding }: { planId: string; finding: SpatialFinding }) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<SpatialExplainResult | 'failed' | null>(null);
  const explain = async () => {
    setBusy(true);
    setSaid((await explainFinding(planId, finding.id)) ?? 'failed');
    setBusy(false);
  };
  return (
    <View style={styles.row} testID={`spatial-finding-${finding.id}`}>
      <Text variant="bodyLg">{finding.statement}</Text>
      {said && said !== 'failed' ? (
        <View style={styles.group} testID={`spatial-explained-${finding.id}`}>
          <Text variant="body">{said.explanation}</Text>
          <Text variant="caption" tone="tertiary">
            {said.reader === 'model' ? SPATIAL_APP.byModel : SPATIAL_APP.byTatva}
          </Text>
          {said.fallbackReason === 'consent_required' ? (
            <Text variant="caption" tone="tertiary">
              {SPATIAL_APP.consent}
            </Text>
          ) : null}
        </View>
      ) : (
        <>
          <Text variant="small" tone="secondary">
            {finding.reason}
          </Text>
          {said === 'failed' ? (
            <Text variant="small" tone="secondary">
              {SPATIAL_APP.explainFailed}
            </Text>
          ) : null}
          <Button
            label={SPATIAL_APP.explain}
            accessibilityLabel={SPATIAL_APP.explainA11y(finding.statement)}
            variant="tertiary"
            size="md"
            fullWidth={false}
            loading={busy}
            loadingLabel={SPATIAL_APP.explaining}
            onPress={() => void explain()}
            testID={`spatial-explain-${finding.id}`}
          />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: space[12], paddingVertical: space[8] },
  header: { flexDirection: 'row', alignItems: 'center', gap: space[12] },
  headerText: { flex: 1, gap: space[4] },
  row: {
    gap: space[4],
    padding: space[12],
    borderRadius: radius.card,
    backgroundColor: color.surfaceCard,
  },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between' },
  group: { gap: space[4] },
});
