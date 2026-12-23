import type { PortfolioConsentOwn, ProjectSummary } from '@tatva/contracts';
import { useState } from 'react';
import { View } from 'react-native';
import { Button } from '@/components/Button';
import { ListRow } from '@/components/Display';
import { Stack } from '@/components/Layout';
import { Banner } from '@/components/States';
import { Text } from '@/components/Text';
import { ApiError } from '@/lib/api';
import { formatDay } from '@/lib/dates';
import { useLoad } from '@/lib/design';
import { useFeatures } from '@/lib/features';
import {
  latestOpen,
  portfolioConsentApi,
  portfolioConsentOn,
  refusalRule,
} from '@/lib/portfolio-consent';
import { usePortfolioWords } from '@/lib/portfolio-words';
import { projectRecordApi } from '@/lib/project-record';
import { ASK } from './copy';

/** Jobs whose work was agreed: the ones the server lets a professional ask about. */
const ASKABLE = new Set<ProjectSummary['status']>(['active', 'handover', 'closed']);

export interface ClientPermissionLoaded {
  requests: PortfolioConsentOwn[];
  jobs: ProjectSummary[];
}

type Loaded = ClientPermissionLoaded;

async function load(portfolioProjectId: string): Promise<Loaded> {
  const [own, jobs] = await Promise.all([
    portfolioConsentApi.listOwn(portfolioProjectId),
    // The job list answers 404 while the project record is off: then there is no job to ask about.
    projectRecordApi.list({ limit: 20 }).catch((e: unknown) => {
      if (e instanceof ApiError && e.status === 404) return { data: [], next_cursor: null };
      throw e;
    }),
  ]);
  return {
    requests: own.data,
    jobs: jobs.data.filter((j) => j.my_side === 'professional' && ASKABLE.has(j.status)),
  };
}

export interface ClientPermissionState {
  data: ClientPermissionLoaded | null;
  error: unknown;
  reload: () => void;
}

/**
 * The professional's requests on one portfolio project and their agreed jobs, loaded once and
 * shared by the "Client permission" section and the provenance badges (P2.16), so the two never
 * disagree. `portfolioProjectId` null loads nothing (the switch is off, or not on Preview).
 * `version` (the project's `updated_at`) reads again after a save, since an edit can make a
 * request stale.
 */
export function useClientPermission(
  portfolioProjectId: string | null,
  version = '',
): ClientPermissionState {
  const key = `client-permission:${portfolioProjectId ?? ''}:${version}`;
  const state = useLoad(
    async () =>
      portfolioProjectId ? { key, loaded: await load(portfolioProjectId) } : { key, loaded: null },
    key,
  );
  // `useLoad` keeps the last answer while a new key reads, and when that read fails. A read made
  // for an older version of the project could claim an agreement the saved edit made stale, so
  // only an answer for this exact project and version counts (fails closed).
  const current = state.data?.key === key ? state.data.loaded : null;
  return {
    data: current,
    error: current ? null : state.error,
    reload: state.reload,
  };
}

/**
 * P2.6 design parity: the professional's side of portfolio consent, in the portfolio editor's
 * preview step. Shows the latest request on this project (from
 * `GET /professionals/me/portfolio-projects/{id}/consent-requests`); "Ask your client" lists the
 * professional's agreed jobs (`GET /projects`) and asks the homeowner of the chosen one
 * (`POST .../consent-requests`); an unanswered request can be taken back (`POST .../cancel`).
 * Not drawn at all while `portfolio_consent` is off. The editor shares its load with the
 * provenance badges through `useClientPermission` and `ClientPermissionView`.
 */
export function ClientPermission({
  portfolioProjectId,
  offline,
}: {
  portfolioProjectId: string;
  offline: boolean;
}) {
  const on = portfolioConsentOn(useFeatures());
  if (!on) return null;
  return <ClientPermissionBody portfolioProjectId={portfolioProjectId} offline={offline} />;
}

function ClientPermissionBody({
  portfolioProjectId,
  offline,
}: {
  portfolioProjectId: string;
  offline: boolean;
}) {
  const state = useClientPermission(portfolioProjectId);
  return (
    <ClientPermissionView portfolioProjectId={portfolioProjectId} offline={offline} state={state} />
  );
}

export function ClientPermissionView({
  portfolioProjectId,
  offline,
  state,
}: {
  portfolioProjectId: string;
  offline: boolean;
  state: ClientPermissionState;
}) {
  const { data, error, reload } = state;
  const w = usePortfolioWords();
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setFailure(null);
    try {
      await action();
      setChoosing(false);
      reload();
    } catch (err) {
      const rule = refusalRule(err);
      setFailure((rule && ASK.refused[rule]) || ASK.failed);
    } finally {
      setBusy(false);
    }
  }

  if (!data) {
    return error ? (
      <View testID="client-permission">
        <Banner tone="danger" title={ASK.failed} />
      </View>
    ) : null;
  }

  const latest = latestOpen(data.requests);
  let line: string;
  let canAsk = true;
  if (!latest) line = ASK.intro;
  else if (latest.status === 'pending') {
    line = latest.content_current ? ASK.pending(formatDay(latest.requested_at)) : ASK.changed;
    canAsk = false;
  } else if (latest.status === 'granted') {
    line = latest.content_current
      ? ASK.granted(formatDay(latest.granted_at ?? latest.requested_at))
      : ASK.changed;
    canAsk = !latest.content_current;
  } else if (latest.status === 'declined') line = ASK.declined;
  else line = ASK.revoked;

  return (
    <Stack gap={12} testID="client-permission">
      <Text variant="title3" accessibilityRole="header">
        {ASK.title}
      </Text>
      <Text variant="body" tone="secondary" testID="client-permission-line">
        {w(line)}
      </Text>
      {failure ? <Banner tone="danger" title={w(failure)} /> : null}
      {latest?.status === 'pending' ? (
        <Button
          label={ASK.cancel}
          variant="tertiary"
          disabled={offline || busy}
          reason={offline ? ASK.offline : undefined}
          onPress={() => void run(() => portfolioConsentApi.cancel(portfolioProjectId, latest.id))}
          testID="client-permission-cancel"
        />
      ) : null}
      {canAsk && !choosing ? (
        <Button
          label={ASK.ask}
          variant="secondary"
          disabled={offline || busy}
          reason={offline ? ASK.offline : undefined}
          onPress={() => setChoosing(true)}
          testID="client-permission-ask"
        />
      ) : null}
      {canAsk && choosing ? (
        <Stack gap={4}>
          <Text variant="label">{w(ASK.choose)}</Text>
          {data.jobs.length === 0 ? (
            <Text variant="small" tone="secondary">
              {ASK.noJobs}
            </Text>
          ) : (
            data.jobs.map((j) => (
              <ListRow
                key={j.id}
                title={j.title}
                supporting={j.counterpart_name}
                disabled={offline || busy}
                onPress={() => void run(() => portfolioConsentApi.ask(portfolioProjectId, j.id))}
                testID={`client-permission-job-${j.id}`}
              />
            ))
          )}
        </Stack>
      ) : null}
    </Stack>
  );
}
