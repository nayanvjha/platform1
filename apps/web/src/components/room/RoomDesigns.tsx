'use client';

import { ROOM_DESIGN_LINE, RoomDesigns as Designs } from '@tatva/contracts';
import { bedroom } from '@tatva/core';
import { Button } from '@tatva/ui-web/ui/Button';
import { useCallback, useEffect, useRef, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import type { Project, Version } from '../room-view/types';
import styles from './designs.module.css';
import room from './room.module.css';

const T = bedroom.DESIGNS;
const why = (code: string) =>
  code === 'NETWORK' ? T.offline : code === 'RATE_LIMITED' ? T.busy : T.away;
interface Seen {
  typed: string;
  round: number;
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
  fetcher,
}: {
  project: Pick<Project, 'id' | 'facts'>;
  version: Pick<Version, 'n' | 'scene' | 'options' | 'estimate'>;
  fetcher?: typeof fetch | undefined;
}) {
  const key = `${project.id}/${v.n}`;
  const [now, setNow] = useState<Seen | null>(seen.get(key) ?? null);
  const [busy, setBusy] = useState(!now);
  const [problem, setProblem] = useState<{ why: string; typed: string; round: number } | null>(
    null,
  );
  const [text, setText] = useState(now?.typed ?? '');
  /** Only the newest ask may answer. */
  const turn = useRef(0);
  const { facts } = project;
  const ask = useCallback(
    async (typed: string, round: number) => {
      const mine = ++turn.current;
      const r = await memberFetch(
        '/room/designs',
        Designs,
        { method: 'POST', body: bedroom.designsAsk(facts, v, typed, round) },
        fetcher,
      );
      if (mine !== turn.current) return;
      setBusy(false);
      if (!r.ok) return setProblem({ why: why(r.code), typed, round });
      const next = { typed, round, got: r.data };
      seen.set(key, next);
      setNow(next);
    },
    [facts, v, key, fetcher],
  );
  const go = (typed: string, round: number) => {
    setText(typed);
    setProblem(null);
    setBusy(true);
    void ask(typed, round);
  };
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!seen.has(key)) void ask('', 0);
    return () => {
      turn.current += 1;
    };
  }, [ask, key]);

  const designs = now?.got.designs ?? [];
  return (
    <section className={styles.designs} aria-labelledby="room-designs">
      <div className={styles.top}>
        <h2 id="room-designs">{T.title}</h2>
        <p>{T.lede}</p>
      </div>
      <form
        className={styles.form}
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) go(text, 0);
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
          <Button type="submit" size="sm" loading={busy} loadingLabel="Working">
            {T.show}
          </Button>
        </div>
        <div className={room.chips}>
          {bedroom.LIKES.map((x) => (
            <button
              key={x}
              type="button"
              className={room.chip}
              disabled={busy}
              onClick={() => go(x, 0)}
            >
              {x}
            </button>
          ))}
        </div>
      </form>
      <div role="status">{busy ? <p>{T.working}</p> : null}</div>
      {problem ? (
        <div role="alert" className={room.look}>
          <p>{problem.why}</p>
          <Button variant="tertiary" size="sm" onClick={() => go(problem.typed, problem.round)}>
            {T.again}
          </Button>
        </div>
      ) : null}
      {now && !designs.length && !busy ? <p>{T.none}</p> : null}
      {designs.length ? (
        <>
          <ul className={styles.cards} aria-busy={busy}>
            {designs.map((d) => (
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
          <p className={room.quiet}>{ROOM_DESIGN_LINE}</p>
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
