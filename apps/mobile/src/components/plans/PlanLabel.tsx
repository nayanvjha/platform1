import { planLabel, professionalApprovalOf, type PlanDetail } from '@tatva/contracts';
import { scaleKnown } from '@tatva/design';
import { View } from 'react-native';
import { Text } from '@/components/Text';
import { useLoad } from '@/lib/design';
import { planReviewApi } from '@/lib/plan-review';

/**
 * PS-05 (FR-8): the honest label of the plan version on screen: the level words, their one line,
 * the version and what Tatva checks do not cover. Read from the stored scene, whatever the scale
 * gate switch says. A level 4 status reads the project's approvals; unread, it claims neither way.
 */
export function PlanLabel({ detail }: { detail: PlanDetail }) {
  const project = detail.project_id ?? null;
  const approvable = planLabel({
    planStatus: detail.status,
    scaleKnown: true,
    hasApproval: true,
  });
  // Only a level 4 status asks the server; every other label is read from the plan alone.
  if (approvable.output_level === 4 && project !== null)
    return <ApprovedLabel detail={detail} project={project} />;
  return <Label detail={detail} hasApproval={null} />;
}

function ApprovedLabel({ detail, project }: { detail: PlanDetail; project: string }) {
  const approvals = useLoad(
    () => planReviewApi.approvals(project),
    `plan-label:${detail.id}:${detail.current_version}`,
  );
  const hasApproval = approvals.data
    ? professionalApprovalOf(approvals.data.data, detail.id, detail.current_version)
    : null;
  return <Label detail={detail} hasApproval={hasApproval} />;
}

function Label({ detail, hasApproval }: { detail: PlanDetail; hasApproval: boolean | null }) {
  const l = planLabel({
    planStatus: detail.status,
    scaleKnown: scaleKnown(detail.scene),
    version: detail.current_version,
    hasApproval,
  });
  return (
    <View testID="plan-label">
      <Text variant="label">{l.label}</Text>
      <Text variant="caption" tone="secondary">
        {[l.hint, l.sizes, l.version, l.notChecked].filter(Boolean).join(' ')}
      </Text>
    </View>
  );
}
