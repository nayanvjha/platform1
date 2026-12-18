import { PlanVersionList, type PlanDetail, type PlanVersionSummary } from '@tatva/contracts';
import { scaleKnown } from '@tatva/design';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { ListRow } from '@/components/Display';
import { Text } from '@/components/Text';
import { api } from '@/lib/api';
import { formatDay, formatTime } from '@/lib/dates';
import { websiteUrl } from '@/lib/links';
import { shareLink } from '@/lib/share';
import { color, radius, size, space } from '@/theme';

/**
 * PS-06 (`mvx_plan_upload_in_project`, FR-6): on the phone's plan viewer, the project the plan
 * belongs to (a chip back to its hub), whether the plan's sizes are measured, its saved versions
 * (read only), Share and "Open on a computer" with a copyable link. Upload and scale stay on a
 * computer; the phone views and shares, which suits a low-end Android. TODO(UX-03): the chip and
 * the version list move onto the shared states kit when it lands.
 */
export const PROJECT_PLAN_COPY = {
  chip: (name: string) => `Project: ${name}`,
  chipHint: 'Opens the project',
  notScaled: 'Not scaled yet. Sizes are not shown until the scale is set on a computer.',
  scaled: 'Sizes are from a scale set with a typed length.',
  uploadedViewOnly: 'Upload and scale are done on a computer',
  versions: 'Versions',
  hideVersions: 'Hide versions',
  versionsLoading: 'Loading versions',
  versionsFailed: 'Versions could not be loaded. Try again.',
  versionRow: (n: number) => `Version ${n}`,
  versionBy: (who: string, at: string) => `${who}, ${at}`,
  share: 'Share',
  openOnComputer: 'Open on a computer',
  copied: 'Link copied. Open it on a computer to upload, scale and edit this plan.',
  noLink: 'Open Tatva on a computer and find this plan in your project.',
  offline: 'You are offline. This is the copy of the plan kept on this phone.',
} as const;

/** The web address of this plan in the Plan Studio, or null when the app has no site address. */
export const planWebAddress = (planId: string): string | null =>
  websiteUrl(`/studio/plan?plan=${encodeURIComponent(planId)}`);

/** True for a plan made from an uploaded drawing (its origin, or an image under a level). */
export const isUploadedPlan = (plan: PlanDetail['scene']): boolean =>
  plan.origin.kind === 'uploaded' || plan.levels.some((l) => Boolean(l.underlay));

/** Chip: "Project: <name>", back to the hub (the hub keeps its place: it is dismissed to). */
export function ProjectPlanChip({ projectId, name }: { projectId: string; name: string }) {
  return (
    <Pressable
      testID="project-plan-chip"
      accessibilityRole="link"
      accessibilityLabel={PROJECT_PLAN_COPY.chip(name)}
      accessibilityHint={PROJECT_PLAN_COPY.chipHint}
      hitSlop={8}
      onPress={() =>
        router.dismissTo({
          pathname: '/plans/project/[id]',
          params: { id: projectId, name },
        })
      }
      style={styles.chip}
    >
      <Text variant="small">{PROJECT_PLAN_COPY.chip(name)}</Text>
    </Pressable>
  );
}

/**
 * The uploaded plan's block under the title: the project chip, the scale line, versions, Share and
 * "Open on a computer". `offline` shows the kept copy's line and pauses what needs the server.
 */
export function ProjectPlanPanel({
  detail,
  project,
  offline,
}: {
  detail: PlanDetail;
  /** The plan's project when this person can open it; null stands the plan alone. */
  project: { id: string; name: string } | null;
  offline: boolean;
}) {
  /** The copy confirmation, said on the screen (and to TalkBack) under the buttons. */
  const [said, onCopied] = useState<string | null>(null);
  const [versions, setVersions] = useState<
    null | 'loading' | 'failed' | readonly PlanVersionSummary[]
  >(null);
  const link = planWebAddress(detail.id);
  const scaled = scaleKnown(detail.scene);

  const loadVersions = () => {
    if (versions !== null && versions !== 'failed') return setVersions(null);
    setVersions('loading');
    api
      .request(`/plans/${encodeURIComponent(detail.id)}/versions?autosaves=false&limit=20`, {
        schema: PlanVersionList,
      })
      .then(
        (r) => setVersions(r.items),
        () => setVersions('failed'),
      );
  };

  return (
    <View style={styles.block} testID="project-plan-panel">
      {project ? <ProjectPlanChip projectId={project.id} name={project.name} /> : null}
      <Text variant="small" tone="secondary" testID="project-plan-scale">
        {scaled ? PROJECT_PLAN_COPY.scaled : PROJECT_PLAN_COPY.notScaled}
      </Text>
      {offline ? (
        <Text variant="small" tone="secondary" accessibilityLiveRegion="polite">
          {PROJECT_PLAN_COPY.offline}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <Button
          label={
            versions && versions !== 'failed'
              ? PROJECT_PLAN_COPY.hideVersions
              : PROJECT_PLAN_COPY.versions
          }
          icon="history"
          variant="secondary"
          fullWidth={false}
          disabled={offline}
          onPress={loadVersions}
          testID="project-plan-versions"
        />
        {link ? (
          <Button
            label={PROJECT_PLAN_COPY.share}
            icon="share"
            variant="secondary"
            fullWidth={false}
            onPress={() => void shareLink(detail.title, link)}
            testID="project-plan-share"
          />
        ) : null}
        <Button
          label={PROJECT_PLAN_COPY.openOnComputer}
          icon="link"
          variant="secondary"
          fullWidth={false}
          onPress={() => {
            if (!link) return onCopied(PROJECT_PLAN_COPY.noLink);
            void Clipboard.setStringAsync(link).then(
              () => onCopied(PROJECT_PLAN_COPY.copied),
              () => onCopied(PROJECT_PLAN_COPY.noLink),
            );
          }}
          testID="project-plan-open-computer"
        />
      </View>
      {said ? (
        <Text variant="small" accessibilityLiveRegion="polite" testID="project-plan-copied">
          {said}
        </Text>
      ) : null}
      {versions === 'loading' ? (
        <Text variant="small" tone="secondary" accessibilityLiveRegion="polite">
          {PROJECT_PLAN_COPY.versionsLoading}
        </Text>
      ) : versions === 'failed' ? (
        <Text variant="small" tone="secondary">
          {PROJECT_PLAN_COPY.versionsFailed}
        </Text>
      ) : versions ? (
        <View testID="project-plan-version-list">
          {versions.map((v) => (
            <ListRow
              key={v.version}
              title={v.label ?? PROJECT_PLAN_COPY.versionRow(v.version)}
              supporting={PROJECT_PLAN_COPY.versionBy(
                v.author.label,
                `${formatDay(v.created_at)}, ${formatTime(v.created_at)}`,
              )}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: space[8] },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
  chip: {
    alignSelf: 'flex-start',
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: space[12],
    borderWidth: size.hairline,
    borderColor: color.borderSubtle,
    backgroundColor: color.surfaceCard,
    borderRadius: radius.ctl,
  },
});
