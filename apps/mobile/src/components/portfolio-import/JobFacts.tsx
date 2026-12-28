import {
  PORTFOLIO_AREA_MAX,
  PORTFOLIO_AREA_MIN,
  PORTFOLIO_BUDGET_LABELS,
  PORTFOLIO_SCOPE_LABELS,
  PORTFOLIO_SCOPE_MAX,
  type PortfolioConsentStage,
  type PortfolioJobFacts,
  type PortfolioScope,
  type ProBudgetBand,
} from '@tatva/contracts';
import { useState } from 'react';
import { Button } from '@/components/Button';
import { FilterChip, StatusPill } from '@/components/Display';
import { Row, Stack } from '@/components/Layout';
import { Banner } from '@/components/States';
import { Text } from '@/components/Text';
import { TextField } from '@/components/TextField';
import { useToast } from '@/components/Overlays';
import { useLoad } from '@/lib/design';
import { useFeatures } from '@/lib/features';
import { ASK } from '@/components/portfolio-consent/copy';
import { portfolioConsentApi, portfolioConsentOn, refusalRule } from '@/lib/portfolio-consent';
import {
  IMPORT_COPY,
  importRefusal,
  portfolioImportApi,
  portfolioImportOn,
  STAGE_COPY,
} from '@/lib/portfolio-import';
import { usePortfolioWords } from '@/lib/portfolio-words';
import { portfolioErrorCopy } from '@/lib/portfolio';
import type { Tone } from '@/theme';

/**
 * HZ-04: the job facts of a portfolio project, read once per saved version and shared by the
 * editor's Details step (edit the facts) and Preview step (where the client's permission stands).
 * Nothing is read while `mvx_portfolio_import` is off; then the editor is exactly as before.
 * What is typed is kept here, not in the step, so it is still there after Back or Next.
 */
export function useJobFacts(portfolioProjectId: string | null, version = '') {
  const on = portfolioImportOn(useFeatures());
  const key = `job-facts:${on ? (portfolioProjectId ?? '') : ''}:${version}`;
  const state = useLoad(
    async () =>
      on && portfolioProjectId
        ? { key, facts: await portfolioImportApi.facts(portfolioProjectId) }
        : { key, facts: null },
    key,
  );
  const facts = state.data?.key === key ? state.data.facts : null;
  const toast = useToast();
  const w = usePortfolioWords();
  const [area, setAreaText] = useState<string | null>(null);
  const [band, setBand] = useState<ProBudgetBand | null | undefined>(undefined);
  const [scope, setScope] = useState<PortfolioScope[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [areaError, setAreaError] = useState<string | null>(null);
  const areaValue = area ?? (facts?.area_sqft == null ? '' : String(facts.area_sqft));
  const bandValue = band === undefined ? (facts?.budget_band ?? null) : band;
  const scopeValue = scope ?? facts?.scope ?? [];
  const changed =
    facts !== null &&
    (area !== null ||
      band !== undefined ||
      (scope !== null && scope.join() !== facts.scope.join()));

  /** Saves what was changed. False when it could not: the reason is on the screen. */
  async function save(): Promise<boolean> {
    if (!changed || !portfolioProjectId) return true;
    const trimmed = areaValue.trim();
    const n = trimmed === '' ? null : Number(trimmed);
    if (n !== null && (!Number.isInteger(n) || n < PORTFOLIO_AREA_MIN || n > PORTFOLIO_AREA_MAX)) {
      setAreaError(IMPORT_COPY.areaHint);
      return false;
    }
    setSaving(true);
    try {
      await portfolioImportApi.patchFacts(portfolioProjectId, {
        area_sqft: n,
        budget_band: bandValue,
        scope: scopeValue,
      });
      setAreaText(null);
      setBand(undefined);
      setScope(null);
      toast(IMPORT_COPY.saved);
      state.reload();
      return true;
    } catch (err) {
      toast(w(portfolioErrorCopy(err)));
      return false;
    } finally {
      setSaving(false);
    }
  }

  return {
    on,
    facts,
    error: facts ? null : state.error,
    reload: state.reload,
    changed,
    saving,
    save,
    area: areaValue,
    areaError,
    setArea: (t: string) => {
      setAreaText(t);
      setAreaError(null);
    },
    band: bandValue,
    setBand: (b: ProBudgetBand | null) => setBand(b),
    scope: scopeValue,
    setScope: (v: PortfolioScope[]) => setScope(v),
  };
}

export type JobFactsState = ReturnType<typeof useJobFacts>;

/** An imported project whose client has not (or no longer) agreed: Publish waits, with this reason. */
export function importPublishReason(facts: PortfolioJobFacts | null): string | null {
  if (!facts?.source_job) return null;
  const s = STAGE_COPY[facts.consent_stage];
  return s.canPublish ? null : s.line;
}

/** The consent route's own refusals (photos still being checked, already asked) in its words. */
function askRefusal(err: unknown): string | null {
  const rule = refusalRule(err);
  return rule ? (ASK.refused[rule] ?? null) : null;
}

const STAGE_TONE: Record<PortfolioConsentStage, Tone> = {
  not_needed: 'neutral',
  not_asked: 'info',
  waiting: 'info',
  ready: 'success',
  stale: 'warning',
  declined: 'danger',
  withdrawn: 'danger',
};

const BANDS = Object.keys(PORTFOLIO_BUDGET_LABELS) as ProBudgetBand[];
const SCOPES = Object.keys(PORTFOLIO_SCOPE_LABELS) as PortfolioScope[];

/** Details step: area, budget band and scope, saved on their own (they are not what a client agrees to). */
export function JobFactsEditor({ state, offline }: { state: JobFactsState; offline: boolean }) {
  const w = usePortfolioWords();
  const facts = state.facts;
  if (!state.on || !facts) return null;
  const { area: areaText, areaError, band: bandValue, scope: scopeValue, changed, saving } = state;

  const toggleScope = (s: PortfolioScope) => {
    const has = scopeValue.includes(s);
    if (!has && scopeValue.length >= PORTFOLIO_SCOPE_MAX) return;
    state.setScope(has ? scopeValue.filter((x) => x !== s) : [...scopeValue, s]);
  };

  return (
    <Stack gap={16}>
      <Text variant="title3" accessibilityRole="header">
        {w(IMPORT_COPY.factsTitle)}
      </Text>
      {facts.source_job ? (
        <Row gap={8} wrap>
          <StatusPill tone="success" icon="status-success" label={IMPORT_COPY.doneOnTatva} />
          <Text variant="small" tone="secondary">
            {IMPORT_COPY.fromJob(facts.source_job.title)}
          </Text>
        </Row>
      ) : null}
      <TextField
        label={IMPORT_COPY.areaLabel}
        value={areaText}
        keyboardType="number-pad"
        helper={IMPORT_COPY.areaHint}
        error={areaError ?? undefined}
        onChangeText={(t) => state.setArea(t.replace(/[^0-9]/g, ''))}
      />
      <Stack gap={8}>
        <Text variant="label">{IMPORT_COPY.budgetLabel}</Text>
        <Row gap={8} wrap>
          {BANDS.map((b) => (
            <FilterChip
              key={b}
              single
              label={PORTFOLIO_BUDGET_LABELS[b]}
              selected={bandValue === b}
              onPress={() => state.setBand(bandValue === b ? null : b)}
            />
          ))}
        </Row>
      </Stack>
      <Stack gap={8}>
        <Text variant="label">{IMPORT_COPY.scopeLabel}</Text>
        <Row gap={8} wrap>
          {SCOPES.map((s) => (
            <FilterChip
              key={s}
              label={PORTFOLIO_SCOPE_LABELS[s]}
              selected={scopeValue.includes(s)}
              disabled={!scopeValue.includes(s) && scopeValue.length >= PORTFOLIO_SCOPE_MAX}
              onPress={() => toggleScope(s)}
            />
          ))}
        </Row>
      </Stack>
      <Button
        label={IMPORT_COPY.save}
        variant="secondary"
        size="md"
        loading={saving}
        loadingLabel="Saving"
        disabled={!changed || offline}
        reason={offline ? 'Connect to the internet to save.' : undefined}
        onPress={() => void state.save()}
      />
    </Stack>
  );
}

/**
 * Preview step: where the client's permission stands for an imported project, and the one-tap ask
 * for the job it came from. The ask exists only while `portfolio_consent` is on (counsel wording).
 */
export function ImportPermission({
  portfolioProjectId,
  state,
  offline,
  onAsked,
}: {
  portfolioProjectId: string;
  state: JobFactsState;
  offline: boolean;
  onAsked?: () => void;
}) {
  const toast = useToast();
  const w = usePortfolioWords();
  const consentOn = portfolioConsentOn(useFeatures());
  const [asking, setAsking] = useState(false);
  const facts = state.facts;
  if (!state.on || !facts?.source_job) return null;
  const stage = facts.consent_stage;
  const canAsk = consentOn && (stage === 'not_asked' || stage === 'stale');

  async function ask() {
    if (!facts?.source_job) return;
    setAsking(true);
    try {
      await portfolioConsentApi.ask(portfolioProjectId, facts.source_job.id);
      state.reload();
      onAsked?.();
    } catch (err) {
      toast(w(askRefusal(err) ?? importRefusal(err) ?? portfolioErrorCopy(err)));
    } finally {
      setAsking(false);
    }
  }

  return (
    <Stack gap={12}>
      <Banner
        tone={STAGE_TONE[stage]}
        title={w(STAGE_COPY[stage].line)}
        message={IMPORT_COPY.fromJob(facts.source_job.title)}
      />
      {canAsk ? (
        <Button
          label="Ask client for permission"
          loading={asking}
          loadingLabel="Asking"
          disabled={offline}
          reason={offline ? 'Connect to the internet to ask.' : undefined}
          onPress={() => void ask()}
        />
      ) : null}
      {!consentOn && (stage === 'not_asked' || stage === 'stale') ? (
        <Text variant="small" tone="secondary">
          Asking clients opens soon. Your draft is saved.
        </Text>
      ) : null}
    </Stack>
  );
}
