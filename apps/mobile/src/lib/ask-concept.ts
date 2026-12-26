import { useEffect, useState } from 'react';
import { ApiError } from './api';
import { aiSelectionsApi } from './ai-selections';
import {
  emptyChoice,
  enquiryShareApi,
  loadShareOptions,
  ownedProjects,
  type ShareChoice,
  type ShareOptions,
} from './enquiry-share';

/** What came of the concept "Ask a professional" brought along. */
export type AskConcept =
  | { status: 'none' }
  | { status: 'loading' }
  | { status: 'failed' }
  /** Nowhere of their own to share it from. */
  | { status: 'no_project' }
  /** Not in their project yet: one press puts it there. */
  | { status: 'unsaved'; project: { id: string; name: string } }
  | { status: 'ready' };

/** The share with this one concept ticked and nothing else, or null when the project lacks it. */
async function shareWith(project: { id: string; name: string }, conceptId: string) {
  const options = await loadShareOptions(project.id, project.name, true);
  if (!options.concepts.some((c) => c.id === conceptId)) return null;
  return { options, choice: { ...emptyChoice(), conceptIds: [conceptId] } };
}

/**
 * AI-12 FR-9: the concept a member pressed "Ask a professional" on, attached to the consultation
 * request. A request shares concepts from the member's own home project, so this finds the project the
 * picture is in; when it is in none it offers to save it there, and never does that by itself. The person
 * can still take it off before sending.
 */
export function useAskConcept(
  conceptId: string | undefined,
  on: boolean,
  onReady: (share: { options: ShareOptions; choice: ShareChoice }) => void,
): { state: AskConcept; save: () => void; retry: () => void; saving: boolean } {
  const active = on && !!conceptId;
  const [state, setState] = useState<AskConcept>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!active) return;
    let live = true;
    const find = async (): Promise<AskConcept> => {
      const target = await aiSelectionsApi.target(conceptId!).catch((e: unknown) => {
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      });
      if (!target) return { status: 'none' };
      const own = ownedProjects((await enquiryShareApi.projects()).data);
      const at = target.project ?? target.projects.find((p) => own.some((o) => o.id === p.id));
      const project = at && own.some((o) => o.id === at.id) ? at : null;
      if (!project) return { status: 'no_project' };
      const share = await shareWith(project, conceptId!);
      if (!share) return { status: 'unsaved', project };
      if (live) onReady(share);
      return { status: 'ready' };
    };
    find().then(
      (next) => live && setState(next),
      () => live && setState({ status: 'failed' }),
    );
    return () => {
      live = false;
    };
    // `onReady` only sets state in the screen; the concept is attached once per read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, conceptId, attempt]);

  const save = () => {
    if (state.status !== 'unsaved' || saving) return;
    setSaving(true);
    aiSelectionsApi
      .choose(state.project.id, { redesign_version_id: conceptId!, role: 'concept' })
      .then(() => shareWith(state.project, conceptId!))
      .then((share) => {
        if (!share) return setState({ status: 'failed' });
        onReady(share);
        setState({ status: 'ready' });
      })
      .catch(() => setState({ status: 'failed' }))
      .finally(() => setSaving(false));
  };
  return {
    state: active ? state : { status: 'none' },
    save,
    saving,
    retry: () => {
      setState({ status: 'loading' });
      setAttempt((n) => n + 1);
    },
  };
}
