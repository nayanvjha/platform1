import {
  PORTFOLIO_BUDGET_LABELS,
  PORTFOLIO_SCOPE_LABELS,
  PortfolioProof,
  type PortfolioProof as Proof,
} from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { StyleSheet, View } from 'react-native';
import { Text } from '@/components/Text';
import { api } from '@/lib/api';
import { usePublicRead } from '@/lib/discovery';
import { featureOn, useFeatures } from '@/lib/features';
import { color, radius, size, space } from '@/theme';

export const DONE_ON_TATVA = {
  title: 'Done on Tatva',
  year: (y: number) => `Finished through Tatva in ${y}`,
  noYear: 'Finished through Tatva',
  area: (sqft: number) => `${sqft.toLocaleString('en-IN')} sq ft`,
} as const;

/** The facts line under "Done on Tatva": year, area, budget band and scope, each when known. */
export function proofFacts(p: Proof): string[] {
  return [
    p.area_sqft !== null ? DONE_ON_TATVA.area(p.area_sqft) : null,
    p.budget_band ? PORTFOLIO_BUDGET_LABELS[p.budget_band] : null,
    ...p.scope.map((s) => PORTFOLIO_SCOPE_LABELS[s]),
  ].filter((f): f is string => f !== null);
}

/** The block itself; nothing unless the project came from a real Tatva job (HZ-04, HZ-07 FR-4). */
export function DoneOnTatvaBlock({ proof }: { proof: Proof | null }) {
  if (!proof?.done_on_tatva) return null;
  const facts = proofFacts(proof);
  return (
    <View style={styles.box} testID="done-on-tatva" accessible accessibilityRole="text">
      <View style={styles.row}>
        <Icon name="checklist" size={size.iconSm} color={color.textPrimary} />
        <Text variant="label">{DONE_ON_TATVA.title}</Text>
      </View>
      <Text variant="small" tone="secondary">
        {proof.year !== null ? DONE_ON_TATVA.year(proof.year) : DONE_ON_TATVA.noYear}
      </Text>
      {facts.length > 0 ? (
        <Text variant="small" tone="secondary">
          {facts.join(' · ')}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * HZ-04 on a public project page: reads `GET /portfolio-projects/{id}/proof` only while `mvx_portfolio_import` is on. A 404 (switch off,
 * older server) or a failed read shows nothing, so the page is unchanged.
 */
export function DoneOnTatva({ projectId }: { projectId: string }) {
  const on = featureOn(useFeatures(), 'mvx_portfolio_import');
  const read = usePublicRead(
    on ? `project-proof:${projectId}` : null,
    () =>
      api.request(`/portfolio-projects/${encodeURIComponent(projectId)}/proof`, {
        schema: PortfolioProof,
        screenId: 'H-34',
      }),
    PortfolioProof,
  );
  return <DoneOnTatvaBlock proof={read.data} />;
}

const styles = StyleSheet.create({
  box: {
    gap: space[4],
    padding: space[12],
    borderRadius: radius.tile,
    backgroundColor: color.bgSubtle,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[8] },
});
