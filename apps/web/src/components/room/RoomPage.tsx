'use client';

import type { Project, Reply } from '../room-view/types';
import { Button } from '@tatva/ui-web/ui/Button';
import { useCallback, useEffect, useRef, useState } from 'react';
import { KeepLine } from './KeepLine';
import { useKeptRoom } from './kept-room';
import { LiveLine } from './LiveLine';
import { Room } from './Room';
import { serverEngine, whyOf, type Engine, type Failed, type Job } from './room-engine';
import { currentVersion, keepRoom, loadRoom, said } from './room-model';
import styles from './room.module.css';
import { RoomDesigns } from './RoomDesigns';
import { RoomPicture } from './RoomPicture';
import { RoomShut, type Shut } from './RoomShut';
import { StartRoom } from './StartRoom';

/**
 * One room, seen from above or in 3D, with one price and one box to ask for a change. A
 * change is shown first and happens only on a yes. Every version is kept in this browser, or, once a
 * member asks for it, in their project and then only there: `room` names one kept before.
 */
export function RoomPage({
  engine,
  account = false,
  signedIn = false,
  room,
  send = false,
  quotation = false,
  looks = false,
  designs = false,
  furnish = false,
  picture = false,
  ideas = false,
  fetcher,
}: {
  engine?: Engine;
  account?: boolean;
  signedIn?: boolean;
  room?: string;
  /** A kept room can go to a professional (`lab_send_room`). */
  send?: boolean;
  /** And a quotation can be read beside it (`lab_quote_check`). */
  quotation?: boolean;
  /** A look can be chosen from pictures (`lab_room_looks`). */
  looks?: boolean;
  /** Three designs of its look can be asked for (`lab_room_designs`). */
  designs?: boolean;
  /** Those designs can hold furniture, walls and ceiling too (`lab_room_furnish`). */
  furnish?: boolean;
  /** A realistic picture of the room can be asked for (`lab_room_picture`). */
  picture?: boolean;
  /** Tatva AI can write ideas for its look (`lab_room_ideas`). */
  ideas?: boolean;
  fetcher?: typeof fetch;
}) {
  const [project, setProject] = useState<Project | null | 'opening'>('opening');
  const [reply, setReply] = useState<Reply | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<Failed | null>(null);
  const [here, setHere] = useState(true);
  const [refused, setRefused] = useState(false);
  const [keeping, setKeeping] = useState(false);
  const [shut, setShut] = useState<Shut | null>(null);
  const [edited, setEdited] = useState(false);
  const { kept, keep, open: fetchRoom, close } = useKeptRoom(fetcher);
  const steps = useRef<Engine | null>(null);
  /** "Not now" shuts the sheet at once. What is asked before its answer is back runs right after it. */
  const letting = useRef(false);
  const after = useRef<[Job, (() => void) | undefined] | null>(null);

  const take = useCallback((r: Awaited<ReturnType<typeof fetchRoom>>) => {
    if (typeof r === 'string') return setShut(r);
    setShut(null);
    setProject(r.project);
    setEdited(r.plan_edited);
    setReply(null);
  }, []);
  const reopen = (id: string) => void fetchRoom(id).then(take);

  useEffect(() => {
    steps.current = engine ?? serverEngine();
    if (account && room) {
      void fetchRoom(room).then(take);
      return;
    }
    // Storage is read after the first paint, so the server and the browser draw the same page.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setProject(loadRoom(window.localStorage));
  }, [engine, account, room, fetchRoom, take]);

  const run = async (job: Job, done?: () => void, from = project) => {
    if (busy || keeping || from === 'opening') return;
    if (letting.current) {
      after.current = [job, done];
      setBusy(true);
      return;
    }
    if (job.do === 'drop' && from) {
      letting.current = true;
      setProject({ ...from, proposal: null });
    } else setBusy(true);
    setFailed(null);
    let next: Project | null = null;
    try {
      const r = await steps.current!.run(from, job);
      next = r.project;
      setProject(r.project);
      setReply(r.reply);
      // The plan takes the place of the form: from its top, not from where the button was.
      if (!from?.versions.length && r.project.versions.length) window.scrollTo({ top: 0 });
      if (kept.in === 'account') void keep(r.project);
      else if (r.project.versions.length) setHere(keepRoom(window.localStorage, r.project));
      done?.();
    } catch (e) {
      if (job.do === 'drop') setProject(from);
      setFailed({ job, why: whyOf(e) });
    } finally {
      letting.current = false;
      setBusy(false);
      const waiting = after.current;
      after.current = null;
      if (waiting && next) void run(...waiting, next);
    }
  };

  const keepIt = async (p: Project) => {
    const first = kept.in === 'here';
    setKeeping(first);
    const ok = await keep(p);
    setKeeping(false);
    setRefused(first && !ok);
    if (!first || !ok) return;
    // From now on it is in the account alone, so nothing of it stays on a shared computer.
    keepRoom(window.localStorage, null);
    window.history.replaceState(null, '', `/studio/room?room=${p.id}`);
  };
  const startNew = () => {
    const safe = kept.in === 'account' && kept.state === 'saved';
    const ask =
      kept.in === 'account'
        ? 'Start a new room? Your last change to this one is not kept.'
        : 'Start a new room? This one is removed from this browser.';
    if (!safe && !window.confirm(ask)) return;
    if (kept.in === 'account') {
      close();
      window.history.replaceState(null, '', '/studio/room');
    } else keepRoom(window.localStorage, null);
    setEdited(false);
    setProject(null);
    setReply(null);
  };

  const again = failed ? (
    <div className={styles.look} role="alert">
      <p>{failed.why} Nothing was changed.</p>
      <Button variant="tertiary" size="sm" onClick={() => void run(failed.job)}>
        Try again
      </Button>
    </div>
  ) : null;

  if (project === 'opening' && shut && room)
    return <RoomShut why={shut} next={`/studio/room?room=${room}`} onAgain={() => reopen(room)} />;
  if (project === 'opening')
    return (
      <p className={styles.opening} role="status">
        Opening your room
      </p>
    );
  const v = project ? currentVersion(project) : null;
  if (!project || !v)
    return (
      <div className={styles.page}>
        <StartRoom busy={busy} onStart={(words) => void run({ do: 'start', words })} />
        {reply && !busy ? (
          <div className={styles.look} role="alert">
            <p>{said(reply.text)}</p>
          </div>
        ) : null}
        {again}
      </div>
    );

  return (
    <div className={styles.page}>
      <Room
        project={project}
        reply={reply}
        busy={busy}
        failed={failed}
        looks={looks}
        designs={
          designs
            ? (x) => (
                <RoomDesigns
                  key={x.n}
                  project={project}
                  version={x}
                  furnish={furnish}
                  picture={picture}
                  ideas={ideas}
                  signedIn={signedIn}
                  fetcher={fetcher}
                />
              )
            : undefined
        }
        picture={
          // With designs, a picture is made of the one that was chosen, beside it.
          picture && signedIn && !designs
            ? (x) => <RoomPicture key={x.n} version={x} fetcher={fetcher} />
            : undefined
        }
        run={(job, done) => void run(job, done)}
        note={
          edited
            ? 'This plan was also changed in Plan Studio. That version stays in the plan’s history; a change here starts from the room you see.'
            : null
        }
        under={<LiveLine live={reply?.live} fetcher={fetcher} />}
        foot={
          <>
            <KeepLine
              kept={kept}
              here={here}
              account={account}
              signedIn={signedIn}
              failed={refused}
              busy={keeping}
              wait={busy}
              onKeep={() => void keepIt(project)}
              onOpen={() => reopen(project.id)}
              onNew={startNew}
            />
            {kept.in === 'account' && kept.state === 'saved' && (send || quotation) ? (
              <p className={styles.next}>
                {send ? (
                  <a className={styles.link} href={`/studio/room/send?room=${project.id}`}>
                    Send it to a professional
                  </a>
                ) : null}
                {quotation ? (
                  <a className={styles.link} href={`/studio/room/quotation?room=${project.id}`}>
                    Check a quotation
                  </a>
                ) : null}
              </p>
            ) : null}
          </>
        }
      />
    </div>
  );
}
