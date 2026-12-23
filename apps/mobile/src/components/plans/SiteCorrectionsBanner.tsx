import {
  SITE_CORRECTION_OWNER_WARNING,
  type SiteCorrectionPreview,
  type SiteCorrectionProposal,
} from '@tatva/contracts';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Banner } from '@/components/States';
import { Text } from '@/components/Text';
import { ApiError } from '@/lib/api';
import { siteCorrectionsApi, visitWithCorrections } from '@/lib/site-visit';
import { space } from '@/theme';

/** PS-03 copy (English; Hindi keys go beside these when the phone gets its Hindi pass). */
export const SITE_CORRECTION_COPY = {
  ready: (n: number) => `Site visit corrections ready (${n})`,
  readyBody: 'Your professional measured walls that differ from the plan.',
  show: 'Show the corrections',
  hide: 'Hide the corrections',
  apply: 'Apply',
  applyConfirm: 'Apply this change',
  notNow: 'Not now',
  redraw: 'Redraw this wall in Plan Studio',
  ownerOnly: 'Only the plan owner can apply this',
  stale: 'The plan changed after this visit, so these corrections cannot be applied to it.',
  applied: 'New version saved: corrected from the site visit.',
  failed: 'The correction was not applied. Check your connection and try again.',
  tryAgain: 'Try again',
  loadFailed: 'The site visit corrections could not be loaded.',
} as const;

/**
 * PS-03 (FR-6, FR-7): on the plan, the owner sees the corrections a submitted site visit found.
 * Each "move one side" proposal has Apply, which first shows the warning that a review or approval
 * of the earlier version does not carry over and asks again; the rest say to redraw. Hidden while
 * either switch is off (the server answers 404), offline, and when nothing needs correcting.
 * Restoring the earlier version from the history is the undo.
 */
export function SiteCorrectionsBanner({
  planId,
  paused,
  onApplied,
}: {
  planId: string;
  paused: boolean;
  onApplied: () => void;
}) {
  const [preview, setPreview] = useState<SiteCorrectionPreview | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (paused) return;
    let live = true;
    void (async () => {
      try {
        const visit = visitWithCorrections((await siteCorrectionsApi.visits(planId)).items);
        const next = visit ? await siteCorrectionsApi.preview(visit.id) : null;
        if (!live) return;
        setFailed(false);
        setPreview(next);
      } catch (e) {
        if (!live) return;
        // 404: site visits or inside-face corrections are switched off. Nothing to show.
        setFailed(!(e instanceof ApiError && e.status === 404));
        setPreview(null);
      }
    })();
    return () => {
      live = false;
    };
  }, [planId, paused, attempt]);

  const apply = useCallback(
    async (p: SiteCorrectionProposal) => {
      if (!preview) return;
      setBusy(true);
      try {
        await siteCorrectionsApi.apply(planId, preview.visit_id, [p.id]);
        setSaid(SITE_CORRECTION_COPY.applied);
        setConfirming(null);
        onApplied();
        setAttempt((a) => a + 1);
      } catch {
        setSaid(SITE_CORRECTION_COPY.failed);
      } finally {
        setBusy(false);
      }
    },
    [planId, preview, onApplied],
  );

  if (paused) return null;
  if (failed)
    return (
      <Banner
        tone="warning"
        title={SITE_CORRECTION_COPY.loadFailed}
        action={
          <Button
            label={SITE_CORRECTION_COPY.tryAgain}
            variant="tertiary"
            onPress={() => setAttempt((a) => a + 1)}
          />
        }
      />
    );
  if (!preview || preview.proposals.length === 0)
    return said ? <Banner tone="success" title={said} /> : null;
  const n = preview.proposals.length;
  return (
    <View style={styles.wrap} testID="site-corrections">
      <Banner
        tone="info"
        title={SITE_CORRECTION_COPY.ready(n)}
        message={SITE_CORRECTION_COPY.readyBody}
        action={
          <Button
            label={open ? SITE_CORRECTION_COPY.hide : SITE_CORRECTION_COPY.show}
            variant="tertiary"
            onPress={() => setOpen((o) => !o)}
            testID="site-corrections-toggle"
          />
        }
      />
      {said ? <Text accessibilityLiveRegion="polite">{said}</Text> : null}
      {open ? (
        <View style={styles.list}>
          {preview.stale ? <Text tone="secondary">{SITE_CORRECTION_COPY.stale}</Text> : null}
          {preview.proposals.map((p) => (
            <View key={p.id} style={styles.item} testID={`site-correction-${p.id}`}>
              <Text>{p.words}</Text>
              <Text variant="caption" tone="secondary">
                Measured {p.measured_inside_mm.toLocaleString('en-IN')} mm inside, drawn{' '}
                {p.drawn_inside_mm.toLocaleString('en-IN')} mm. {p.reason}
              </Text>
              {p.outcome !== 'apply_side_move' ? (
                <Button
                  label={SITE_CORRECTION_COPY.redraw}
                  variant="secondary"
                  onPress={() => router.push(`/plans/edit/${planId}`)}
                />
              ) : !preview.can_apply ? (
                <Text tone="secondary">{SITE_CORRECTION_COPY.ownerOnly}</Text>
              ) : preview.stale ? null : confirming === p.id ? (
                <View style={styles.confirm}>
                  <Text accessibilityRole="alert">{SITE_CORRECTION_OWNER_WARNING}</Text>
                  <Button
                    label={SITE_CORRECTION_COPY.applyConfirm}
                    onPress={() => void apply(p)}
                    disabled={busy}
                    testID="site-correction-confirm"
                  />
                  <Button
                    label={SITE_CORRECTION_COPY.notNow}
                    variant="tertiary"
                    onPress={() => setConfirming(null)}
                  />
                </View>
              ) : (
                <Button
                  label={SITE_CORRECTION_COPY.apply}
                  variant="secondary"
                  onPress={() => setConfirming(p.id)}
                  testID="site-correction-apply"
                />
              )}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space[8] },
  list: { gap: space[12] },
  item: { gap: space[4] },
  confirm: { gap: space[8] },
});
