import type { PortfolioConsentOwn } from '@tatva/contracts';
import { StatusPill } from '@/components/Display';
import { Stack } from '@/components/Layout';
import { Text } from '@/components/Text';
import { formatDay } from '@/lib/dates';
import { provenanceOf } from '@/lib/portfolio-consent';
import { usePortfolioWords } from '@/lib/portfolio-words';
import { PROVENANCE } from './copy';

/**
 * P2.16 design parity (screen 094): where a portfolio project came from, under its title in the
 * editor's preview. Read only from the professional's consent requests
 * (`GET /professionals/me/portfolio-projects/{id}/consent-requests`, shared with the "Client
 * permission" section): "From {job}" and "Allowed by the homeowner on {day}" show only while the
 * latest request is agreed and the project still shows exactly what was agreed (`provenanceOf`).
 * Hidden while the form has unsaved edits, since the homeowner never saw those. The editor draws
 * it only while `portfolio_consent` is on. Public portfolio reads do not carry consent, so the
 * badges are marked as the professional's own view.
 */
export function ProvenanceBadges({
  requests,
  unsaved,
}: {
  requests: PortfolioConsentOwn[] | null | undefined;
  unsaved: boolean;
}) {
  const w = usePortfolioWords();
  const provenance = !unsaved && requests ? provenanceOf(requests) : null;
  if (!provenance) return null;
  return (
    <Stack gap={8} testID="portfolio-provenance">
      {provenance.projectTitle ? (
        <Text variant="body" tone="secondary" testID="portfolio-provenance-from">
          {PROVENANCE.from(provenance.projectTitle)}
        </Text>
      ) : null}
      <StatusPill
        tone="success"
        icon="status-success"
        label={PROVENANCE.allowed(formatDay(provenance.grantedAt))}
      />
      <Text variant="caption" tone="tertiary">
        {w(PROVENANCE.onlyYou)}
      </Text>
    </Stack>
  );
}
