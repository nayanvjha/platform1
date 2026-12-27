import { PANEL_WORDS as W, type ProjectRef } from '@tatva/contracts';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ApiError } from '@/lib/api';
import { useIsOffline } from '@/lib/connection';
import { useLoad } from '@/lib/design';
import { projectRecordApi } from '@/lib/project-record';
import { jobHref } from '@/lib/project-routes';
import { usePull } from '@/lib/pull';
import { journeyApi } from '@/lib/quotes';
import { useReloadOnReturn } from '@/lib/reload-on-return';
import { PushedScreen } from '../PushedScreen';
import { DeniedPanel, ErrorState, Skeleton } from '../states/StateKit';
import { BrainPanelView } from './BrainPanelView';

/** INT-07 FR-6: the Project Brain as a full screen on the phone. Offline it shows the kept copy. */
export function BrainPanelScreen({
  projectId,
  name,
  footer,
  onBack,
  onOpen,
  onBrief,
}: {
  projectId: string;
  name?: string;
  footer: ReactNode;
  onBack: () => void;
  onOpen: (ref: ProjectRef) => void;
  onBrief?: () => void;
}) {
  const offline = useIsOffline();
  const { data, error, reload, setData, reading } = useLoad(
    () => journeyApi.panel(projectId),
    `hp-panel:${projectId}`,
  );
  useReloadOnReturn(reload);
  const pull = usePull(reading, reload);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const resolve = async (key: string, keep: 'a' | 'b') => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      setData(await journeyApi.resolve(projectId, { key, keep }));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  /** The conversation the job began in; the job's own page when it cannot be read. */
  const ask = async (jobId: string) => {
    try {
      const job = await projectRecordApi.get(jobId);
      router.push(`/messages/${encodeURIComponent(job.conversation_id)}`);
    } catch {
      router.push(jobHref(jobId));
    }
  };
  const shut = error instanceof ApiError && (error.status === 404 || error.status === 403);
  return (
    <PushedScreen
      title={W.title}
      subtitle={name}
      onBack={onBack}
      footer={footer}
      footerEdge
      pull={pull}
    >
      {data ? (
        <BrainPanelView
          panel={data}
          busy={busy}
          offline={offline}
          error={failed ? W.failed : null}
          onOpen={onOpen}
          onResolve={(key, keep) => void resolve(key, keep)}
          onAsk={(jobId) => void ask(jobId)}
          onBrief={onBrief}
        />
      ) : shut ? (
        <DeniedPanel onBack={onBack} />
      ) : error ? (
        <ErrorState title={W.title} message={W.failed} onRetry={reload} />
      ) : (
        <Skeleton preset="lines" lines={8} />
      )}
    </PushedScreen>
  );
}
