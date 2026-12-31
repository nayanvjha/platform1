import { wallWords } from '@tatva/design';
import {
  type PlanScene,
  SITE_CORRECTION_OWNER_WARNING,
  type SiteCorrectionPreview,
  type SiteCorrectionProposal,
  type SiteVisitSummary,
} from '@tatva/contracts';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { useToast } from '@/components/Overlays';
import { Banner, Skeleton } from '@/components/States';
import { Text } from '@/components/Text';
import { ApiError } from '@/lib/api';
import {
  differenceWords,
  newestSubmitted,
  olderDifferences,
  siteCorrectionsApi,
  visitWithCorrections,
} from '@/lib/site-visit';
import { space } from '@/theme';

/** PS-03 copy (English; Hindi keys go beside these when the phone gets its Hindi pass). */
export const SITE_CORRECTION_COPY = {
  ready: (n: number) => `Site visit corrections ready (${n})`,
  readyBody: 'Your professional measured walls that differ from the plan.',
  /** Two walls that one move settles, for example the two long walls of a room. */
  sameMove: (n: number) => `This one change settles ${n} measured walls.`,
  show: 'Show the corrections',
  hide: 'Hide the corrections',
  showReadings: 'Show the readings',
  hideReadings: 'Hide the readings',
  apply: 'Apply',
  applyConfirm: 'Apply this change',
  notNow: 'Not now',
  redraw: 'Redraw this wall in Plan Studio',
  ownerOnly: 'Only the plan owner can apply this',
  stale: 'The plan changed after this visit, so these corrections cannot be applied to it.',
  applied: 'New version saved: corrected from the site visit.',
  failed: 'The correction was not applied. Check your connection and try again.',
  refused: 'The correction was not applied: it no longer fits this plan. Open the plan again.',
  tryAgain: 'Try again',
  loading: 'Loading the site visit corrections',
  offline: 'Connect to see them and apply them.',
  none: 'No corrections needed',
  noneBody: 'Every wall measured on site matches the plan.',
  older: (n: number) => `Site visit readings that differ (${n})`,
  olderBody:
    'They were read centre to centre by an older app, so no correction is worked out from them. Ask for the walls to be measured again.',
  loadFailed: 'The site visit corrections could not be loaded.',
} as const;

/**
 * PS-03 (FR-6, FR-7): on the plan, the owner sees the corrections a submitted site visit found.
 * Each "move one side" proposal has Apply, which first shows the warning that a review or approval
 * of the earlier version does not carry over and asks again; the rest say to redraw. Hidden while
 * either switch is off (the server answers 404) and on a plan nobody has measured; a visit
 * with nothing to correct says so. Readings an older app took centre to centre are listed as read.
 * Restoring the earlier version from the history is the undo.
 */
export function SiteCorrectionsBanner({
  planId,
  scene,
  paused,
  onApplied,
}: {
  planId: string;
  /** The plan on the screen, for the names of the rooms a wall belongs to. */
  scene: PlanScene;
  paused: boolean;
  onApplied: () => void;
}) {
  const [preview, setPreview] = useState<SiteCorrectionPreview | null>(null);
  /** The submitted visit being shown; null while none is known. */
  const [visit, setVisit] = useState<SiteVisitSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const toast = useToast();

  useEffect(() => {
    if (paused) return;
    let live = true;
    void (async () => {
      try {
        const { items } = await siteCorrectionsApi.visits(planId);
        if (!live) return;
        const found = visitWithCorrections(items);
        setVisit(found ?? newestSubmitted(items));
        // Only a plan with something to load draws the loading row.
        setLoading(found !== null);
        const next = found ? await siteCorrectionsApi.preview(found.id) : null;
        if (!live) return;
        setLoading(false);
        setFailed(false);
        setPreview(next);
      } catch (e) {
        if (!live) return;
        setLoading(false);
        setVisit(null);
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
        // The list closes up under the finger, which can carry the line above out of sight.
        toast(SITE_CORRECTION_COPY.applied);
        setConfirming(null);
        onApplied();
        setAttempt((a) => a + 1);
      } catch (e) {
        setSaid(e instanceof ApiError ? SITE_CORRECTION_COPY.refused : SITE_CORRECTION_COPY.failed);
      } finally {
        setBusy(false);
      }
    },
    [planId, preview, onApplied, toast],
  );

  if (paused) {
    const waiting = preview?.proposals.length ?? 0;
    // The plan screen says it is offline; this says what waits.
    return waiting ? (
      <Banner
        tone="info"
        title={SITE_CORRECTION_COPY.ready(waiting)}
        message={SITE_CORRECTION_COPY.offline}
      />
    ) : null;
  }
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
  if (loading && !preview)
    return (
      // Its own key: Android kept this label on the view the loaded corrections were drawn in.
      <View
        key="loading"
        accessible
        accessibilityLabel={SITE_CORRECTION_COPY.loading}
        testID="site-corrections-loading"
      >
        <Skeleton preset="row" />
      </View>
    );
  if (!visit) return said ? <Banner tone="success" title={said} /> : null;
  const older = olderDifferences(visit);
  const all = preview?.proposals ?? [];
  // Opposite walls that agree ask for the same move: one change, said once.
  const sameAs = (a: SiteCorrectionProposal, b: SiteCorrectionProposal) =>
    Boolean(a.move && b.move) &&
    a.room_id === b.room_id &&
    a.move?.side === b.move?.side &&
    a.move?.delta_mm === b.move?.delta_mm;
  const proposals = all.filter((p, i) => all.findIndex((q) => q === p || sameAs(q, p)) === i);
  const n = proposals.length;
  const canApply = !preview?.stale && proposals.some((p) => p.outcome === 'apply_side_move');
  if (n + older.length === 0)
    return (
      <Banner
        tone="success"
        title={said ?? SITE_CORRECTION_COPY.none}
        {...(said ? {} : { message: SITE_CORRECTION_COPY.noneBody })}
      />
    );
  return (
    <View key="loaded" style={styles.wrap} testID="site-corrections">
      <Banner
        tone="info"
        title={
          canApply ? SITE_CORRECTION_COPY.ready(n) : SITE_CORRECTION_COPY.older(n + older.length)
        }
        message={SITE_CORRECTION_COPY.readyBody}
        action={
          <Button
            label={
              canApply
                ? open
                  ? SITE_CORRECTION_COPY.hide
                  : SITE_CORRECTION_COPY.show
                : open
                  ? SITE_CORRECTION_COPY.hideReadings
                  : SITE_CORRECTION_COPY.showReadings
            }
            variant="tertiary"
            onPress={() => setOpen((o) => !o)}
            testID="site-corrections-toggle"
          />
        }
      />
      {said ? <Text accessibilityLiveRegion="polite">{said}</Text> : null}
      {open ? (
        <View style={styles.list}>
          {preview?.stale && n ? <Text tone="secondary">{SITE_CORRECTION_COPY.stale}</Text> : null}
          {proposals.map((p) => (
            <View key={p.id} style={styles.item} testID={`site-correction-${p.id}`}>
              <Text>{p.words}</Text>
              <Text variant="caption" tone="secondary">
                Measured {p.measured_inside_mm.toLocaleString('en-IN')} mm inside, drawn{' '}
                {p.drawn_inside_mm.toLocaleString('en-IN')} mm. {p.reason}
                {all.filter((q) => sameAs(p, q)).length > 1
                  ? ` ${SITE_CORRECTION_COPY.sameMove(all.filter((q) => sameAs(p, q)).length)}`
                  : ''}
              </Text>
              {p.outcome === 'ambiguous' ? null : p.outcome === 'needs_redraw' ? (
                <Button
                  label={SITE_CORRECTION_COPY.redraw}
                  variant="secondary"
                  onPress={() => router.push(`/plans/edit/${planId}`)}
                />
              ) : !preview?.can_apply ? (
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
          {older.length ? (
            <View style={styles.item} testID="site-older-readings">
              {older.map((d) => (
                <Text key={d.wall_id}>
                  {`${wallWords(scene, d.wall_id)}: ${differenceWords(
                    d.drawn_mm,
                    d.measured_mm,
                    visit.tolerance_mm ?? 0,
                    false,
                    true,
                  )}.`}
                </Text>
              ))}
              <Text variant="caption" tone="secondary">
                {SITE_CORRECTION_COPY.olderBody}
              </Text>
            </View>
          ) : null}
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
