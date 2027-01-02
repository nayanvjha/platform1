'use client';

import { ROOM_DESIGN_LINE, ROOM_FURNISH_LINE, RoomDesigns as Designs } from '@tatva/contracts';
import { bedroom } from '@tatva/core';
import { Button } from '@tatva/ui-web/ui/Button';
import { useCallback, useEffect, useRef, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import type { Project, Version } from '../room-view/types';
import { DesignPictures, useDesignPictures } from './DesignPictures';
import { RoomIdeas, useRoomIdeas } from './RoomIdeas';
import styles from './designs.module.css';
import room from './room.module.css';

const T = bedroom.DESIGNS;
const why = (code: string) =>
  code === 'NETWORK' ? T.offline : code === 'RATE_LIMITED' ? T.busy : T.away;
interface Seen {
  typed: string;
  round: number;
  full: boolean;
  got: Designs;
}
/** What was last shown for a room, so that another tab and back does not work it out again. */
const seen = new Map<string, Seen>();

/**
 * Three designs of the look of this version of the room, with their reasons. They are ideas: they
 * change nothing, and the drawings are made by code from the person's own plan.
 */
export function RoomDesigns({
  project,
  version: v,
  furnish = false,
  picture = false,
  ideas = false,
  signedIn = false,
  fetcher,
}: {
  project: Pick<Project, 'id' | 'facts'>;
  version: Pick<Version, 'n' | 'scene' | 'options' | 'estimate'>;
  /** Furniture, walls and ceiling may be asked for too (`lab_room_furnish`). */
  furnish?: boolean;
  /** One of them can be made into a realistic picture (`lab_room_picture`). */
  picture?: boolean;
  /** Tatva AI can write ideas for it (`lab_room_ideas`), for whoever may have pictures. */
  ideas?: boolean;
  signedIn?: boolean;
  fetcher?: typeof fetch | undefined;
}) {
  const key = `${project.id}/${v.n}`;
  const [now, setNow] = useState<Seen | null>(seen.get(key) ?? null);
  const [busy, setBusy] = useState(!now);
  const [problem, setProblem] = useState<{
    why: string;
    typed: string;
    round: number;
    full: boolean;
  } | null>(null);
  const [text, setText] = useState(now?.typed ?? '');
  /** What the next ask is for: the plain look, or furniture and ceiling as well. */
  const [full, setFull] = useState(now?.full ?? false);
  /** Only the newest ask may answer. */
  const turn = useRef(0);
  const { facts } = project;
  const ask = useCallback(
    async (typed: string, round: number, full: boolean) => {
      const mine = ++turn.current;
      const r = await memberFetch(
        '/room/designs',
        Designs,
        { method: 'POST', body: bedroom.designsAsk(facts, v, typed, round, full) },
        fetcher,
      );
      if (mine !== turn.current) return;
      setBusy(false);
      if (!r.ok) return setProblem({ why: why(r.code), typed, round, full });
      const next = { typed, round, full, got: r.data };
      seen.set(key, next);
      setNow(next);
    },
    [facts, v, key, fetcher],
  );
  const go = (typed: string, round: number, all = full) => {
    setFull(all);
    setText(typed);
    setProblem(null);
    setBusy(true);
    void ask(typed, round, all);
  };
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!seen.has(key)) void ask('', 0, false);
    return () => {
      turn.current += 1;
    };
  }, [ask, key]);

  const designs = now?.got.designs ?? [];
  const pictures = useDesignPictures(v, picture && signedIn, fetcher);
  const written = useRoomIdeas(key, facts, v, fetcher);
  const ideasOpen = ideas && pictures.open;
  const [writing, setWriting] = useState(false);
  const own = writing && ideasOpen;
  const working = own ? written.busy : busy;
  const show = (typed: string) => {
    setText(typed);
    if (own) void written.ask(typed);
    else go(typed, 0);
  };
  const makeIt = (pick: number, title: string) =>
    now &&
    pictures.make(
      bedroom.picturedDesign(
        bedroom.designsAsk(facts, v, now.typed, now.round, now.full),
        pick,
        title,
      ),
    );
  return (
    <section className={styles.designs} aria-labelledby="room-designs">
      <div className={styles.top}>
        <h2 id="room-designs">{own ? bedroom.IDEAS.title : T.title}</h2>
        <p>{own ? bedroom.IDEAS.lede : full ? T.furnishLede : T.lede}</p>
      </div>
      {furnish || ideasOpen ? (
        <div role="group" aria-label={T.choose} className={room.chips}>
          {(furnish ? [false, true] : [false]).map((all) => (
            <button
              key={String(all)}
              type="button"
              className={room.chip}
              aria-pressed={!own && full === all}
              disabled={busy || written.busy}
              onClick={() => {
                setWriting(false);
                if (full !== all) go(text, 0, all);
              }}
            >
              {all ? T.furnish : T.plain}
            </button>
          ))}
          {ideasOpen ? (
            <button
              type="button"
              className={room.chip}
              aria-pressed={own}
              disabled={busy}
              onClick={() => setWriting(true)}
            >
              {bedroom.IDEAS.choose}
            </button>
          ) : null}
        </div>
      ) : null}
      <form
        className={styles.form}
        onSubmit={(e) => {
          e.preventDefault();
          if (!working) show(text);
        }}
      >
        <label htmlFor="room-likes">{T.ask}</label>
        <div className={room.composer}>
          <input
            id="room-likes"
            value={text}
            maxLength={500}
            placeholder={T.example}
            autoComplete="off"
            onChange={(e) => setText(e.target.value)}
          />
          <Button type="submit" size="sm" loading={working} loadingLabel="Working">
            {own ? bedroom.IDEAS.write : T.show}
          </Button>
        </div>
        <div className={room.chips}>
          {bedroom.LIKES.map((x) => (
            <button
              key={x}
              type="button"
              className={room.chip}
              disabled={working}
              onClick={() => show(x)}
            >
              {x}
            </button>
          ))}
        </div>
      </form>
      <div role="status">
        {own && written.busy ? <p>{bedroom.IDEAS.working}</p> : null}
        {!own && busy ? <p>{full ? T.furnishWorking : T.working}</p> : null}
      </div>
      {problem && !own ? (
        <div role="alert" className={room.look}>
          <p>{problem.why}</p>
          <Button
            variant="tertiary"
            size="sm"
            onClick={() => go(problem.typed, problem.round, problem.full)}
          >
            {T.again}
          </Button>
        </div>
      ) : null}
      {now && !designs.length && !busy && !own ? <p>{T.none}</p> : null}
      <DesignPictures of={pictures} fetcher={fetcher} />
      {own ? <RoomIdeas of={written} pictures={pictures} fetcher={fetcher} /> : null}
      {designs.length && !own ? (
        <>
          <ul className={styles.cards} aria-busy={busy}>
            {designs.map((d, i) => (
              <li key={d.title}>
                {d.drawing ? (
                  // Drawn for this ask and kept nowhere, so it has no address to optimise.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`data:image/png;base64,${d.drawing}`}
                    alt={T.alt(d.title)}
                    width={768}
                    height={512}
                  />
                ) : null}
                <div className={styles.words}>
                  <h3>{d.title}</h3>
                  <p>{d.idea}</p>
                  <ul className={styles.colours}>
                    {d.colours.map((c) => (
                      <li key={c.where}>
                        <span className={styles.swatch} style={{ background: c.hex }} />
                        <span>
                          {c.where}: {c.name}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {pictures.open ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busy || pictures.stopped}
                      loading={pictures.asking === d.title}
                      loadingLabel={bedroom.PICTURES.asking}
                      aria-label={`${bedroom.PICTURES.make}: ${d.title}`}
                      onClick={() => makeIt(i, d.title)}
                    >
                      {bedroom.PICTURES.make}
                    </Button>
                  ) : picture && !signedIn && now?.got.pictures ? (
                    <a className={room.link} href="/sign-in?next=/studio/room">
                      {bedroom.PICTURES.signIn}
                    </a>
                  ) : null}
                  {d.pieces?.length ? (
                    <details>
                      <summary>{T.pieces}</summary>
                      <dl>
                        {d.pieces.map((p, i) => (
                          <div key={i}>
                            <dt>{T.size(p.size_mm)}</dt>
                            <dd>
                              <strong>{bedroom.sentence(p.what)}</strong>{' '}
                              {p.why.length ? bedroom.sentence(p.why.join(', ')) : null}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </details>
                  ) : null}
                  {d.surfaces?.length ? (
                    <details>
                      <summary>{T.surfaces}</summary>
                      <dl>
                        {d.surfaces.map((s) => (
                          <div key={s.where}>
                            <dt>{s.where}</dt>
                            <dd>{bedroom.sentence(s.what)}</dd>
                          </div>
                        ))}
                      </dl>
                    </details>
                  ) : null}
                  <details>
                    <summary>{T.why}</summary>
                    <dl>
                      {d.reasons.map((r) => (
                        <div key={r.topic}>
                          <dt>{r.topic}</dt>
                          <dd>
                            <strong>{bedroom.sentence(r.what)}</strong> {r.why}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    {d.weak.length ? (
                      <>
                        <h4>{T.weak}</h4>
                        <p>{d.weak.join(' ')}</p>
                      </>
                    ) : null}
                  </details>
                  <details>
                    <summary>{T.made}</summary>
                    <dl>
                      {d.materials.map((m) => (
                        <div key={m.where}>
                          <dt>{m.where}</dt>
                          <dd>{bedroom.sentence(m.what)}</dd>
                        </div>
                      ))}
                      {d.light.length ? (
                        <div>
                          <dt>{T.light}</dt>
                          <dd>
                            {d.light.map((l) => `${l.what}, ${T.lumens(l.lumens)}.`).join(' ')}{' '}
                            {T.lightNote}
                          </dd>
                        </div>
                      ) : null}
                    </dl>
                  </details>
                </div>
              </li>
            ))}
          </ul>
          <p className={room.quiet}>{now?.full ? ROOM_FURNISH_LINE : ROOM_DESIGN_LINE}</p>
          {now && now.round < bedroom.LAST_ROUND ? (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => go(now.typed, now.round + 1)}
            >
              {T.others}
            </Button>
          ) : null}
          {now?.got.open.length ? (
            <details className={styles.open}>
              <summary>{T.open}</summary>
              <ul>
                {now.got.open.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            </details>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
