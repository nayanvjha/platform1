import {
  CanvasAccessList,
  CanvasInvite,
  CanvasShareCreated,
  ProjectMember,
  type CanvasShareRole,
  type ProjectMemberRole,
} from '@tatva/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { z } from 'zod';
import { api } from '../api';

/** MB-07 (`mvx_moodboard_notes`): who can open one moodboard. */
const enc = encodeURIComponent;
const S = 'B-04' as const;
const NoContent = z.undefined();

export const peopleApi = {
  list: (docId: string) =>
    api.request(`/canvas/documents/${enc(docId)}/access`, {
      schema: CanvasAccessList,
      screenId: S,
    }),
  /** The home project's own member, so the change is for the whole project. */
  change: (projectId: string, memberId: string, role: ProjectMemberRole) =>
    api.request(`/home-projects/${enc(projectId)}/members/${enc(memberId)}`, {
      method: 'PATCH',
      body: { role },
      schema: ProjectMember,
      screenId: S,
    }),
  removeMember: (projectId: string, memberId: string) =>
    api.request(`/home-projects/${enc(projectId)}/members/${enc(memberId)}`, {
      method: 'DELETE',
      schema: NoContent,
      screenId: S,
    }),
  /** A link, or a professional who was asked. */
  stop: (shareId: string) =>
    api.request(`/canvas/shares/${enc(shareId)}`, {
      method: 'DELETE',
      schema: NoContent,
      screenId: S,
    }),
  link: (docId: string, role: CanvasShareRole, days: number) =>
    api.request(`/canvas/documents/${enc(docId)}/shares`, {
      method: 'POST',
      body: { role, expires_in_days: days },
      schema: CanvasShareCreated,
      screenId: S,
    }),
  invite: (docId: string, professionalId: string, role: CanvasShareRole) =>
    api.request(`/canvas/documents/${enc(docId)}/invites`, {
      method: 'POST',
      body: { professional_id: professionalId, role },
      schema: CanvasInvite,
      screenId: S,
    }),
};

export const UNDO_MS = 5000;

/**
 * FR-4: a removal can be taken back for five seconds, so it is sent when they are over. Closing the
 * panel or leaving the app sends it at once: a person who was removed never stays because of that.
 */
export function useRemovals(onSent: () => void, onFailed: (key: string) => void) {
  const [waiting, setWaiting] = useState<readonly string[]>([]);
  const jobs = useRef(new Map<string, { send: () => Promise<unknown>; timer: Timer }>());
  const tell = useRef({ onSent, onFailed });
  useEffect(() => {
    tell.current = { onSent, onFailed };
  });
  const end = useCallback((key: string, send: boolean) => {
    const job = jobs.current.get(key);
    if (!job) return;
    jobs.current.delete(key);
    clearTimeout(job.timer);
    if (!send) return setWaiting((w) => w.filter((k) => k !== key));
    void job.send().then(
      () => {
        tell.current.onSent();
        setWaiting((w) => w.filter((k) => k !== key));
      },
      () => {
        tell.current.onFailed(key);
        setWaiting((w) => w.filter((k) => k !== key));
      },
    );
  }, []);
  const remove = useCallback(
    (key: string, send: () => Promise<unknown>) => {
      if (jobs.current.has(key)) return;
      jobs.current.set(key, { send, timer: setTimeout(() => end(key, true), UNDO_MS) });
      setWaiting((w) => [...w, key]);
    },
    [end],
  );
  const flush = useCallback(() => {
    for (const key of [...jobs.current.keys()]) end(key, true);
  }, [end]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s !== 'active' && flush());
    return () => {
      sub.remove();
      flush();
    };
  }, [flush]);
  return { waiting, remove, undo: useCallback((key: string) => end(key, false), [end]) };
}
type Timer = ReturnType<typeof setTimeout>;
