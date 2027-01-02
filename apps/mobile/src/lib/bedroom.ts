import {
  HomeRoomList,
  HomeRoomSaved,
  PlanScene,
  RoomDesigns,
  RoomDrawingDone,
  RoomIdeas,
  RoomPictureState,
  type BedroomLookId,
  type FeatureFlagId,
  type RoomDesignsAsk,
  type RoomIdeasAsk,
  type RoomPicturedDesign,
} from '@tatva/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { api, ApiError, NetworkError } from './api';
import { featureOn, type Features } from './features';
import { cacheScope, readCache, writeCache } from './offline-cache';

/**
 * The bedroom page on the phone. Tatva's server works out every plan, check and price
 * (`/room/step`); the phone names only what it shows and passes the rest back as it came. No part
 * of how a room is worked out is in the app.
 */

const Scene = z.custom<PlanScene>((s) => typeof s === 'object' && s !== null);
const Total = z.looseObject({ total_paise: z.number() });
const Estimate = Total.extend({
  gst_paise: z.number(),
  gst_percent: z.number(),
  by_piece: z.array(z.looseObject({ piece: z.string(), amount_paise: z.number() })),
  not_included: z.array(z.string()),
  gaps: z.array(z.string()),
});
const Note = z.looseObject({ id: z.string(), text: z.string() });
const Asked = z.looseObject({
  answers: z.array(z.looseObject({ label: z.string(), say: z.string() })),
});
const Proposal = z.looseObject({
  id: z.string(),
  title: z.string().optional(),
  words: z.string(),
  understood: z.array(z.looseObject({ label: z.string(), from: z.string(), to: z.string() })),
  not_done: z.array(z.string()),
  assumed: z.array(z.string()),
  moves: z.array(z.string()),
  scene: Scene,
  estimate: Total,
  new_problems: z.array(Note),
  statement: z.looseObject({
    changes: z.array(
      z.looseObject({ item_id: z.string().nullish(), run_id: z.string().nullish() }),
    ),
  }),
  difference_paise: z.number(),
  budget: z.looseObject({ limit_paise: z.number().nullable() }),
  making: z.array(z.looseObject({ text: z.string() })),
  alternatives: z.array(
    z.looseObject({
      id: z.string(),
      steps: z.array(z.string()),
      gives_up: z.array(z.string()),
      scene: Scene,
      estimate: Total,
      checks: z.array(Note),
      difference_paise: z.number(),
    }),
  ),
});
export type RoomProposal = z.infer<typeof Proposal>;
const Finish = z.looseObject({ finish: z.string() });
const Version = z.looseObject({
  n: z.number(),
  from: z.number().nullable(),
  title: z.string(),
  scene: Scene,
  estimate: Estimate,
  checks: z.array(Note),
  options: Finish,
});
export type RoomVersion = z.infer<typeof Version>;
const Project = z.looseObject({
  schema: z.literal('tatva-intelligence-project-1'),
  id: z.uuid(),
  facts: z.array(z.looseObject({ field: z.string(), value: z.unknown() })),
  concepts: z.array(z.looseObject({ id: z.string(), name: z.string(), estimate: Total })),
  versions: z.array(Version),
  current: z.number().nullable(),
  proposal: Proposal.nullable(),
  /** The finish of the change that waits, and of each other way to do it. */
  proposal_options: z.looseObject({ main: Finish, other: z.array(Finish) }).nullish(),
});
export type RoomProject = z.infer<typeof Project>;
const Reply = z.looseObject({
  kind: z.string(),
  text: z.string(),
  /** Who answered, where Tatva AI may read the message; absent when it is not asked at all. */
  live: z.enum(['used', 'limit', 'away', 'consent']).optional().catch(undefined),
  questions: z.array(Asked),
  conflicts: z.array(Asked),
});
export type RoomReply = z.infer<typeof Reply>;
const Done = z.object({ project: Project, reply: Reply });
const Read = HomeRoomSaved.extend({ project: Project, plan_edited: z.boolean() });

export type RoomJob =
  | { do: 'start' | 'say'; words: string }
  | { do: 'accept'; way: string | null }
  | { do: 'drop' }
  | { do: 'choose'; id: string }
  | { do: 'open'; n: number }
  /** Asks for a look; the answer is a change that waits for a yes. */
  | { do: 'look'; look: BedroomLookId };

const enc = encodeURIComponent;
export const bedroomApi = {
  step: (project: RoomProject | null, job: RoomJob) =>
    api.request('/room/step', { method: 'POST', body: { project, job }, schema: Done }),
  drawing: (scene: PlanScene, finish: string) =>
    api.request('/room/drawing', {
      method: 'POST',
      body: { scene, finish },
      schema: RoomDrawingDone,
    }),
  designs: (body: RoomDesignsAsk) =>
    api.request('/room/designs', { method: 'POST', body, schema: RoomDesigns }),
  ideas: (body: RoomIdeasAsk) =>
    api.request('/room/ideas', { method: 'POST', body, schema: RoomIdeas }),
  picture: (scene: PlanScene, finish: string, make: boolean, design?: RoomPicturedDesign) =>
    api.request('/room/picture', {
      method: 'POST',
      body: { scene, finish, make, ...(design && { design }) },
      schema: RoomPictureState,
    }),
  get: (id: string) => api.request(`/home-rooms/${enc(id)}`, { schema: Read }),
  put: (project: RoomProject, revision: number | null) =>
    api.request(`/home-rooms/${enc(project.id)}`, {
      method: 'PUT',
      body: { project, revision },
      schema: HomeRoomSaved,
    }),
  list: (projectId: string) =>
    api.request(`/home-rooms?project_id=${enc(projectId)}`, { schema: HomeRoomList }),
};

const both: readonly FeatureFlagId[] = ['lab_room_page', 'lab_room_save'];
export const bedroomOn = (f: Features) => featureOn(f, 'lab_room_page');
/** Looks chosen from pictures. */
export const looksOn = (f: Features) => bedroomOn(f) && featureOn(f, 'lab_room_looks');
/** Walking through the planned room. */
export const walkOn = (f: Features) => bedroomOn(f) && featureOn(f, 'lab_room_walk');
/** Three designs of its look, with their reasons. */
export const designsOn = (f: Features) => bedroomOn(f) && featureOn(f, 'lab_room_designs');
/** Furniture, walls and ceiling designed for it too, beside the plain designs. */
export const furnishOn = (f: Features) => designsOn(f) && featureOn(f, 'lab_room_furnish');
/** A realistic picture of the planned room. */
export const pictureOn = (f: Features) => bedroomOn(f) && featureOn(f, 'lab_room_picture');
/** Ideas for it that Tatva AI writes, for whoever may have pictures. */
export const ideasOn = (f: Features) =>
  designsOn(f) && pictureOn(f) && featureOn(f, 'lab_room_ideas');
/** Sending a kept room, and reading a quotation against it. */
export const sendOn = (f: Features) => keepRoomsOn(f) && featureOn(f, 'lab_send_room');
export const quotationOn = (f: Features) => keepRoomsOn(f) && featureOn(f, 'lab_quote_check');
export const keepRoomsOn = (f: Features) => both.every((id) => featureOn(f, id));

export const roomHref = (id?: string) => (id ? `/room?id=${enc(id)}` : '/room');

/** The version on show, or null when there is none or its plan is newer than this app. */
export function shownVersion(p: RoomProject): RoomVersion | null {
  const v = p.versions.find((x) => x.n === p.current);
  return v && PlanScene.safeParse(v.scene).success ? v : null;
}

export type KeptState =
  'saving' | 'saved' | 'not-saved' | 'signed-out' | 'elsewhere' | 'locked' | 'gone';
/** Where the room is kept: on this phone, or in the member's project with what became of a save. */
export type Kept = { in: 'phone' } | { in: 'account'; project_id: string; state: KeptState };
export type Shut = 'signed-out' | 'gone' | 'away' | 'offline';
export type Failed = 'offline' | 'busy' | 'away';

const stateOf = (e: unknown): KeptState => {
  if (!(e instanceof ApiError)) return 'not-saved';
  if (e.status === 401) return 'signed-out';
  if (e.status === 404) return 'gone';
  if (e.code === 'DESIGN_VERSION_CONFLICT') return 'elsewhere';
  return e.code === 'PLAN_LOCKED' || e.code === 'PROJECT_ARCHIVED' ? 'locked' : 'not-saved';
};
const failedAs = (e: unknown): Failed =>
  e instanceof NetworkError
    ? 'offline'
    : e instanceof ApiError && e.status === 429
      ? 'busy'
      : 'away';

/** The phone's copy: the room, and where it is kept in the account when it is. */
const PhoneCopy = z.object({
  project: Project.nullable(),
  at: z.object({ project_id: z.string(), revision: z.number() }).nullable(),
  /** False while the last change has not reached the account. */
  saved: z.boolean(),
});
type Copy = z.infer<typeof PhoneCopy>;
const DRAFT = 'bedroom-draft';
const DAYS_30 = 30 * 24 * 60 * 60 * 1000;
const nameOf = (id?: string) => (id ? `bedroom-${id}` : DRAFT);
const readCopy = async (id?: string, who: string | null = cacheScope()): Promise<Copy | null> => {
  const c = (await readCache(nameOf(id), PhoneCopy, Date.now(), who, DAYS_30))?.value;
  return c?.project?.versions.length ? c : null;
};
const NONE: Copy = { project: null, at: null, saved: true };
/** A room made before signing in comes along once, and leaves the signed-out copy behind empty. */
async function readDraft(): Promise<Copy | null> {
  const mine = await readCopy();
  if (mine || cacheScope() === null) return mine;
  const guest = await readCopy(undefined, null);
  if (guest) {
    writeCache(DRAFT, guest);
    writeCache(DRAFT, NONE, new Date(), null);
  }
  return guest;
}

interface Opened {
  project: RoomProject;
  at: Copy['at'];
  edited: boolean;
  /** A change that is only on this phone: to send now, or once there is a connection. */
  left: 'send' | 'wait' | null;
}
/** The room as the account has it. `mine`: a change left on this phone goes on from there. */
async function openKept(id: string, mine: boolean): Promise<Opened | Shut> {
  const copy = await readCopy(id);
  try {
    const r = await bedroomApi.get(id);
    const at = { project_id: r.project_id, revision: r.revision };
    if (mine && copy?.project && !copy.saved && copy.at?.revision === r.revision)
      return { project: copy.project, at, edited: r.plan_edited, left: 'send' };
    writeCache(nameOf(id), { project: r.project, at, saved: true });
    return { project: r.project, at, edited: r.plan_edited, left: null };
  } catch (e) {
    const away = e instanceof NetworkError;
    if (away && copy?.project)
      return {
        project: copy.project,
        at: copy.at,
        edited: false,
        left: copy.saved ? null : 'wait',
      };
    const why = stateOf(e);
    return why === 'signed-out' || why === 'gone' ? why : away ? 'offline' : 'away';
  }
}

/**
 * One room and every step on it. `id` opens a room kept in the account; without it the room last
 * worked on on this phone opens, or none. Saves run one after the other and send only the newest
 * room, so a quick second change never meets the first one as a conflict.
 */
export function useBedroom(id: string | undefined, onKept: (id: string | null) => void) {
  const [room, setRoom] = useState<RoomProject | null | 'opening'>('opening');
  const [reply, setReply] = useState<RoomReply | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ job: RoomJob; why: Failed } | null>(null);
  const [kept, setKept] = useState<Kept>({ in: 'phone' });
  const [keeping, setKeeping] = useState(false);
  const [refused, setRefused] = useState(false);
  const [shut, setShut] = useState<Shut | null>(null);
  const [edited, setEdited] = useState(false);
  const at = useRef<{ id: string; project_id: string; revision: number } | null>(null);
  const next = useRef<RoomProject | null>(null);
  const running = useRef<Promise<boolean> | null>(null);
  const working = useRef(false);

  const send = useCallback(async (): Promise<boolean> => {
    while (next.current) {
      const project: RoomProject = next.current;
      const was = at.current;
      if (was) setKept({ in: 'account', project_id: was.project_id, state: 'saving' });
      try {
        const r = await bedroomApi.put(project, was?.revision ?? null);
        if (next.current === project) next.current = null;
        at.current = { id: project.id, project_id: r.project_id, revision: r.revision };
        writeCache(nameOf(project.id), {
          project: next.current ?? project,
          at: { project_id: r.project_id, revision: r.revision },
          saved: next.current === null,
        });
        setKept({ in: 'account', project_id: r.project_id, state: 'saved' });
      } catch (e) {
        if (was) setKept({ in: 'account', project_id: was.project_id, state: stateOf(e) });
        return false;
      }
    }
    return true;
  }, []);
  const save = useCallback(
    (p: RoomProject): Promise<boolean> => {
      next.current = p;
      const now = at.current;
      if (now)
        writeCache(nameOf(p.id), {
          project: p,
          at: { project_id: now.project_id, revision: now.revision },
          saved: false,
        });
      running.current ??= send().finally(() => {
        running.current = null;
      });
      return running.current;
    },
    [send],
  );

  const take = useCallback((p: RoomProject, where: Copy['at'], state: KeptState) => {
    at.current = where ? { id: p.id, ...where } : null;
    next.current = null;
    setKept(where ? { in: 'account', project_id: where.project_id, state } : { in: 'phone' });
    setShut(null);
    setReply(null);
    setRoom(p);
  }, []);

  const show = useCallback(
    (o: Opened | Shut) => {
      if (typeof o === 'string') return setShut(o);
      setEdited(o.edited);
      take(o.project, o.at, o.left ? 'not-saved' : 'saved');
      if (o.left === 'send') void save(o.project);
    },
    [save, take],
  );

  useEffect(() => {
    let live = true;
    // The room just kept is already on the page.
    if (id && at.current?.id === id) return undefined;
    if (id) void openKept(id, true).then((o) => (live ? show(o) : undefined));
    else
      void readDraft().then((c) => {
        if (!live) return;
        if (c?.project) take(c.project, null, 'saved');
        else setRoom(null);
      });
    return () => {
      live = false;
    };
  }, [id, show, take]);

  const run = async (job: RoomJob): Promise<boolean> => {
    if (working.current || keeping || room === 'opening') return false;
    working.current = true;
    setBusy(true);
    setFailed(null);
    try {
      const r = await bedroomApi.step(room, job);
      setRoom(r.project);
      setReply(r.reply);
      if (at.current) void save(r.project);
      else if (r.project.versions.length)
        writeCache(DRAFT, { project: r.project, at: null, saved: true });
      return true;
    } catch (e) {
      setFailed({ job, why: failedAs(e) });
      return false;
    } finally {
      working.current = false;
      setBusy(false);
    }
  };

  const keep = async () => {
    if (room === 'opening' || !room || busy) return;
    const first = !at.current;
    setKeeping(first);
    const ok = await save(room);
    setKeeping(false);
    setRefused(first && !ok);
    if (!first || !ok) return;
    writeCache(DRAFT, NONE);
    onKept(room.id);
  };

  const startNew = () => {
    if (!at.current) writeCache(DRAFT, NONE);
    at.current = null;
    next.current = null;
    setKept({ in: 'phone' });
    setRefused(false);
    setEdited(false);
    setReply(null);
    setFailed(null);
    setRoom(null);
    onKept(null);
  };

  return {
    room,
    reply,
    busy,
    failed,
    kept,
    keeping,
    refused,
    shut,
    edited,
    run,
    keep,
    startNew,
    reopen: () => {
      const which = id ?? at.current?.id;
      if (!which) return;
      setShut(null);
      void openKept(which, false).then(show);
    },
  };
}
