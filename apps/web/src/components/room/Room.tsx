'use client';

import type { PlanScene, room as kept } from '@tatva/contracts';
import type { Project, Reply } from '../room-view/types';
import { SegmentedControl } from '@tatva/ui-web/kit/SegmentedControl';
import { HonestyLabel } from '@tatva/ui-web/states/HonestyLabel';
import { Button } from '@tatva/ui-web/ui/Button';
import dynamic from 'next/dynamic';
import { useState, type ReactNode } from 'react';
import { RoomPlan } from '../room-view/RoomPlan';
import { ChangeSheet } from './ChangeSheet';
import { Looks } from './Looks';
import type { Failed, Job } from './room-engine';
import {
  answersOf,
  assumedLine,
  currentVersion,
  inFeet,
  mmText,
  money,
  OTHER_PLANS,
  rateWords,
  said,
  tries,
} from './room-model';
import styles from './room.module.css';

/** three.js is loaded only when a person asks for 3D. */
const Room3D = dynamic(() => import('./Room3D'), {
  ssr: false,
  loading: () => <p role="status">Drawing the room in 3D</p>,
});

const same = (a: PlanScene, b: PlanScene) => JSON.stringify(a) === JSON.stringify(b);

/**
 * One designed room: from above or in 3D, with its price, its versions and one box to ask for a
 * change. It keeps nothing itself: the page around it loads the project, takes the steps and saves.
 * `whose` is `client` for a professional, who sees the sizes and the parts of the price opened.
 */
export function Room({
  project,
  reply,
  busy,
  failed,
  run,
  note = null,
  foot,
  under,
  whose = 'mine',
  readOnly = null,
  cost,
  change,
  looks = false,
  designs,
  picture,
}: {
  project: Project;
  reply: Reply | null;
  busy: boolean;
  /** The step that did not work, to try again. */
  failed: Failed | null;
  /** `done` is called when the step has worked. */
  run: (job: Job, done?: () => void) => void;
  /** A line under the drawing. */
  note?: string | null;
  foot?: ReactNode;
  /** A line under what Tatva said. */
  under?: ReactNode;
  whose?: 'mine' | 'client';
  /** Why nothing can be changed here, or null. */
  readOnly?: string | null;
  /**
   * The cost sheet of this version, when the firm prices item by item: it takes the place of the
   * design's own estimate. Null while it is being worked out.
   */
  cost?: kept.ItemisedPrice | null | undefined;
  /** The same for the change that waits for an answer. */
  change?: kept.ItemisedChange | 'failed' | null | undefined;
  /** Looks can be chosen from pictures (`lab_room_looks`). */
  looks?: boolean;
  /** Three designs of the look of this version (`lab_room_designs`). */
  designs?: ((version: Project['versions'][number]) => ReactNode) | undefined;
  /** A realistic picture of this version (`lab_room_picture`). */
  picture?: ((version: Project['versions'][number]) => ReactNode) | undefined;
}) {
  const [view, setView] = useState<'plan' | '3d' | 'look' | 'picture'>('plan');
  const [text, setText] = useState('');
  const v = currentVersion(project);
  if (!v) return null;
  const answers = answersOf(reply);
  const words = whose === 'client' ? said : inFeet;
  const Heading = whose === 'client' ? 'h2' : 'h1';
  const room = whose === 'client' ? 'The room' : 'Your room';
  const budgetOf = whose === 'client' ? 'the budget' : 'your budget';
  const price = cost === undefined ? v.estimate : cost;
  const rates =
    cost === undefined
      ? `${rateWords(v.estimate)}, not a quotation.`
      : cost && cost.example_lines > 0
        ? `${cost.example_lines} of ${cost.lines.length} lines stand on example rates, so this is not your price yet.`
        : 'At the firm’s own rates.';
  const again = failed ? (
    <div className={styles.look} role="alert">
      <p>{failed.why} Nothing was changed.</p>
      <Button variant="tertiary" size="sm" onClick={() => run(failed.job)}>
        Try again
      </Button>
    </div>
  ) : null;
  const total = price?.total_paise ?? null;
  const missing = price
    ? [...price.not_included, ...('gaps' in price ? price.gaps : price.left_out)]
    : [];
  const budget = project.facts.findLast((f) => f.field === 'budget')?.value;
  const limit = typeof budget === 'number' ? budget * 100 : null;
  const more = project.concepts.filter(
    (c) => !project.versions.some((x) => same(x.scene, c.scene)),
  );
  const others = project.versions.filter((x) => x.n !== v.n);
  return (
    <>
      <div className={styles.room}>
        <section className={styles.stage} aria-label="The room">
          <div className={styles.head}>
            <Heading>{whose === 'client' ? `Version ${v.n}` : 'Bedroom'}</Heading>
            <SegmentedControl
              label="Ways to see this room"
              value={view}
              onChange={setView}
              options={[
                { value: 'plan', label: 'Plan' },
                { value: '3d', label: '3D' },
                ...((looks || designs) && !readOnly
                  ? [{ value: 'look' as const, label: 'Look' }]
                  : []),
                ...(picture ? [{ value: 'picture' as const, label: 'Picture' }] : []),
              ]}
            />
          </div>
          {view === 'look' ? (
            <>
              {designs?.(v)}
              {looks ? (
                <Looks version={v} busy={busy} onChoose={(look) => run({ do: 'look', look })} />
              ) : null}
            </>
          ) : view === 'picture' && picture ? (
            picture(v)
          ) : (
            <>
              <div className={styles.view}>
                {view === 'plan' ? (
                  <RoomPlan
                    before={v.scene}
                    after={v.scene}
                    selected=""
                    units={whose === 'client' ? 'mm' : 'ft'}
                    label={`${room} from above, version ${v.n}`}
                  />
                ) : (
                  <Room3D
                    plan={v.scene}
                    finish={v.options.finish}
                    label={`${room} in 3D, version ${v.n}`}
                  />
                )}
              </div>
              <p className={styles.quiet}>
                Version {v.n}, drawn from the sizes{' '}
                {whose === 'client' ? 'in the brief' : 'you gave'}. {assumedLine(project.facts)}
              </p>
            </>
          )}
          {note ? <p className={styles.quiet}>{note}</p> : null}
        </section>
        <section className={styles.side} aria-label="Price and changes">
          {/* Not over a cost sheet at the firm's own rates: that is the firm's price. */}
          {cost === undefined || (cost && cost.example_lines > 0) ? (
            <div>
              <HonestyLabel kind="estimate" />
            </div>
          ) : null}
          <div className={styles.price}>
            <p>
              <strong>{total === null ? 'Pricing' : money(total)}</strong>
              <span>GST included</span>
            </p>
            {limit !== null && total !== null ? (
              <div
                className={styles.bar}
                role="img"
                aria-label={`${Math.round((total / limit) * 100)} percent of ${budgetOf}`}
              >
                <span style={{ width: `${Math.min(100, (total / limit) * 100)}%` }} />
              </div>
            ) : null}
            <p className={styles.quiet}>
              {total === null
                ? 'The cost sheet of this version is being worked out.'
                : limit === null
                  ? rates
                  : total <= limit
                    ? `${money(limit - total)} left of ${money(limit)}. ${rates}`
                    : `${money(total - limit)} over ${money(limit)}. ${rates}`}
            </p>
          </div>
          {price ? (
            <details className={styles.made} open={whose === 'client'}>
              <summary>What it is made of</summary>
              <dl>
                {price.by_piece.map((b) => (
                  <div key={b.piece}>
                    <dt>{b.piece}</dt>
                    <dd>{money(b.amount_paise)}</dd>
                  </div>
                ))}
                <div>
                  <dt>GST at {price.gst_percent}%</dt>
                  <dd>{money(price.gst_paise)}</dd>
                </div>
              </dl>
              <p className={styles.quiet}>Not in this price: {missing.join(', ')}.</p>
            </details>
          ) : null}
          {whose === 'client' ? <Sizes scene={v.scene} /> : null}
          <div className={styles.talk} aria-live="polite">
            {v.checks.map((c) => (
              <p key={c.id} className={styles.look}>
                {words(c.text)}
              </p>
            ))}
            {reply ? <p>{cost === undefined ? words(reply.text) : onSheet(reply, v.n)}</p> : null}
            {under}
          </div>
          {again}
          {readOnly ? <p className={styles.quiet}>{readOnly}</p> : null}
          {readOnly ? null : (
            <form
              className={styles.ask}
              aria-label="Change this room"
              onSubmit={(e) => {
                e.preventDefault();
                if (text.trim()) run({ do: 'say', words: text.trim() }, () => setText(''));
              }}
            >
              <div className={styles.chips}>
                {(answers.length ? answers : tries(v.scene)).map((a) => (
                  <button
                    key={a.say}
                    type="button"
                    className={styles.chip}
                    disabled={busy}
                    onClick={() => run({ do: 'say', words: a.say })}
                  >
                    {words(a.label)}
                  </button>
                ))}
              </div>
              <label htmlFor="room-ask" className="visually-hidden">
                Ask or describe a change
              </label>
              <div className={styles.composer}>
                <input
                  id="room-ask"
                  value={text}
                  maxLength={500}
                  placeholder="Ask or describe a change"
                  autoComplete="off"
                  onChange={(e) => setText(e.target.value)}
                />
                <Button type="submit" size="sm" loading={busy} loadingLabel="Working">
                  Ask
                </Button>
              </div>
            </form>
          )}
          {more.length && !readOnly ? (
            <div className={styles.versions}>
              <h2>Other plans for this room</h2>
              {project.versions.length > 1 ? <p className={styles.quiet}>{OTHER_PLANS}</p> : null}
              <ul>
                {more.map((c) => (
                  <li key={c.id}>
                    <span>
                      {c.name}
                      {cost === undefined ? `, ${money(c.estimate.total_paise)}` : ''}
                    </span>
                    <Button
                      variant="tertiary"
                      size="sm"
                      disabled={busy}
                      aria-label={`Show the plan: ${c.name}`}
                      onClick={() => run({ do: 'choose', id: c.id })}
                    >
                      Show
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {others.length ? (
            <div className={styles.versions}>
              <h2>Earlier versions</h2>
              <ul>
                {others.map((x) => (
                  <li key={x.n}>
                    <span>
                      Version {x.n}
                      {cost === undefined ? `, ${money(x.estimate.total_paise)}` : ''}
                    </span>
                    {readOnly ? null : (
                      <Button
                        variant="tertiary"
                        size="sm"
                        disabled={busy}
                        onClick={() => run({ do: 'open', n: x.n })}
                      >
                        Open version {x.n}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {foot}
        </section>
      </div>
      {project.proposal && !readOnly ? (
        <ChangeSheet
          key={project.proposal.id}
          project={project}
          now={v.scene}
          busy={busy}
          onAccept={(way) =>
            // A look that was taken is next seen on the measured room itself.
            run({ do: 'accept', way }, () => setView((now) => (now === 'look' ? '3d' : now)))
          }
          onDrop={() => run({ do: 'drop' })}
          cost={change}
          colours={looks}
          whose={whose}
        />
      ) : null}
    </>
  );
}

/**
 * What Tatva said, beside a cost sheet. Its rupees come from the design's own estimate, which is not
 * the firm's price, so they are left out or named for what they are.
 */
function onSheet(reply: Reply, n: number): string {
  if (!reply.text.includes('₹')) return said(reply.text);
  if (reply.kind === 'accepted' || reply.kind === 'chosen')
    return `Version ${n} is in front. Its price is above.`;
  if (reply.kind === 'proposal') return 'The change is worked out. Its price is with it.';
  return `${said(reply.text)} The amounts in this answer are from the design’s quick estimate, not from your cost sheet.`;
}

/** The made pieces with their sizes, for the person who has to build them. */
function Sizes({ scene }: { scene: PlanScene }) {
  return (
    <details className={styles.made} open>
      <summary>Sizes, width by depth by height</summary>
      <dl>
        {(scene.cabinet_runs ?? []).map((r) => (
          <div key={r.id}>
            <dt>
              Wardrobe
              {r.modules.length > 1
                ? `, sections of ${r.modules.map((m) => m.width_mm.toLocaleString('en-IN')).join(', ')}`
                : ''}
            </dt>
            <dd>
              {[r.length_mm, r.depth_mm, r.height_mm].map((n) => (n ? mmText(n) : '?')).join(' × ')}
            </dd>
          </div>
        ))}
        {scene.furniture.map((f) => (
          <div key={f.id}>
            <dt>{f.item.label}</dt>
            <dd>{[f.size.width_mm, f.size.depth_mm, f.size.height_mm].map(mmText).join(' × ')}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
