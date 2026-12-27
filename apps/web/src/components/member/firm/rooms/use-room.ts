'use client';

import type { ClientBrief, Project, Reply } from '../../../room-view/types';
import { useCallback, useEffect, useRef, useState } from 'react';
import { serverEngine, whyOf, type Engine, type Failed, type Job } from '../../../room/room-engine';
import type { RoomsApi } from './rooms-api';

export type Saving = 'saved' | 'saving' | 'failed' | 'changed_elsewhere' | 'closed';

/**
 * One client's room on the page: a step is worked out by Tatva's private engine, shown, and saved behind
 * it. Steps and saves go one after the other. When a colleague saved first nothing of theirs is overwritten: the page
 * stops and says so.
 */
export function useRoom(
  api: RoomsApi,
  first: { project: Project; revision: number },
  engine?: Engine,
) {
  const [project, setProject] = useState(first.project);
  const [reply, setReply] = useState<Reply | null>(null);
  const [brief, setBrief] = useState<ClientBrief | null>(null);
  const [waiting, setWaiting] = useState(0);
  const [failed, setFailed] = useState<Failed | null>(null);
  const [saving, setSaving] = useState<Saving>('saved');
  /** The newest project, which the next step in the line starts from. */
  const now = useRef(first.project);
  const line = useRef<Promise<void>>(Promise.resolve());
  /** The newest project not on the server yet, and whether a save is on its way. */
  const next = useRef<Project | null>(null);
  const going = useRef(false);
  const revision = useRef(first.revision);

  const send = useCallback(async () => {
    if (going.current) return;
    going.current = true;
    setSaving('saving');
    let state: Saving = 'saved';
    while (next.current) {
      const p = next.current;
      const r = await api.save(p, revision.current);
      if (!r.ok) {
        state = r.code === 'DESIGN_VERSION_CONFLICT' ? 'changed_elsewhere' : r.code === 'PROJECT_STATE' ? 'closed' : 'failed'; // prettier-ignore
        break;
      }
      revision.current = r.data.revision;
      if (next.current === p) next.current = null;
    }
    going.current = false;
    setSaving(state);
  }, [api]);

  // Leaving with work that is not on the server yet is asked about first.
  useEffect(() => {
    const ask = (e: BeforeUnloadEvent) => {
      if (next.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, []);

  const run = useCallback(
    (job: Job, done?: () => void): Promise<void> => {
      setWaiting((n) => n + 1);
      const step = async () => {
        setFailed(null);
        try {
          const r = await (engine ?? serverEngine()).run(now.current, job);
          if (r.brief) setBrief(r.brief);
          if (job.do !== 'read') {
            now.current = r.project;
            setProject(r.project);
            if (job.do !== 'correct') setReply(r.reply);
            next.current = r.project;
            void send();
          }
          done?.();
        } catch (e) {
          setFailed({ job, why: whyOf(e) });
        } finally {
          setWaiting((n) => n - 1);
        }
      };
      return (line.current = line.current.then(step));
    },
    [engine, send],
  );

  // The brief is worked out again from what is kept.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void run({ do: 'read' });
  }, [run]);

  return {
    project,
    reply,
    brief,
    busy: waiting > 0,
    failed,
    saving,
    run,
    saveAgain: () => void send(),
  };
}
