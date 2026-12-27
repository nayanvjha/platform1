'use client';

import {
  Estimate,
  EstimateList,
  HomeProjectJobList,
  HomeRoomRead,
  QUOTE_CHECK_LINES_MAX,
  QUOTED_THING_LABEL,
  QuoteCheckResult,
  type QuotedThing,
  type QuoteFactState,
  type QuoteLineIn,
  type QuoteLineIs,
  type QuotePieceState,
} from '@tatva/contracts';
import { Button } from '@tatva/ui-web/ui/Button';
import { CheckboxField, SelectField, TextAreaField } from '@tatva/ui-web/ui/Field';
import { useCallback, useEffect, useRef, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import { isOf, labelOf, linesFrom, PIECES, readBack, valueOf, type ReadBack } from './quote-lines';
import { money } from './room-model';
import { RoomShut, type Shut } from './RoomShut';
import room from './room.module.css';
import styles from './send.module.css';

const STATE: Record<QuotePieceState, string> = {
  matches: 'What could be read matches your plan',
  partly: 'Partly read: nothing read so far differs',
  differs: 'Differs from your plan',
  named: 'On the quotation, with nothing to compare',
  left_out: 'The quotation says it is not included',
  missing: 'Not on this quotation',
  not_sure: 'Not sure: some lines are not checked',
};
const FACT: Record<QuoteFactState, string> = {
  same: 'Same',
  close: 'Same, within rounding',
  differs: 'Differs',
  not_said: 'Not found on these lines. Look for it, or ask.',
  unclear: 'Not clear. Ask.',
};
const things = (n: number) => (n === 1 ? 'One thing' : `${n} things`);
/** What was said and not understood is a warning; what was never said is only a question. */
function stateOf(p: QuoteCheckResult['pieces'][number]): string {
  const of = (s: QuoteFactState) => p.facts.filter((f) => f.state === s).length;
  if (p.state === 'partly') return `${STATE.partly}. ${things(of('unclear'))} not clear.`;
  const open = p.state === 'matches' ? of('not_said') : 0;
  return open ? `${STATE.matches}. ${things(open)} not found.` : STATE[p.state];
}
const ORDER: QuotePieceState[] = [
  'differs',
  'missing',
  'left_out',
  'not_sure',
  'partly',
  'named',
  'matches',
];

interface Sent {
  job: string;
  version: number;
  from: string;
}

/**
 * A quotation beside the person's own plan. The person says what each line is for: Tatva
 * only offers a guess, and compares the sizes and materials. No verdict on a price.
 */
export function QuoteCheck({ roomId, fetcher }: { roomId: string; fetcher?: typeof fetch }) {
  const [version, setVersion] = useState<number | null>(null);
  const [shut, setShut] = useState<Shut | null>(null);
  const [ours, setOurs] = useState<Sent[]>([]);
  const [text, setText] = useState('');
  const [lines, setLines] = useState<QuoteLineIn[] | null>(null);
  const [guessed, setGuessed] = useState<ReadonlySet<string>>(new Set());
  const [result, setResult] = useState<QuoteCheckResult | null>(null);
  /** The person's answers by group, read once before the result. Its groups stay while they change. */
  const [back, setBack] = useState<{ groups: ReadBack[]; of: QuoteCheckResult } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const top = useRef<HTMLHeadingElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  const readRoom = useCallback(async () => {
    const r = await memberFetch(`/home-rooms/${roomId}`, HomeRoomRead, {}, fetcher);
    if (!r.ok) return setShut(r.status === 401 ? 'signed-out' : r.status === 404 ? 'gone' : 'away');
    setShut(null);
    setVersion(Number(r.data.project.current));
    // Quotations already sent in this project can be read without pasting them.
    const jobs = await memberFetch(`/home-projects/${r.data.project_id}/jobs`, HomeProjectJobList, {}, fetcher); // prettier-ignore
    if (!jobs.ok) return;
    const found = await Promise.all(
      jobs.data.data.slice(0, 10).map(async (j): Promise<Sent[]> => {
        const e = await memberFetch(`/projects/${j.id}/estimates`, EstimateList, {}, fetcher);
        const newest = e.ok
          ? e.data.data.filter((x) => x.status !== 'draft').sort((a, b) => b.version - a.version)[0]
          : undefined;
        return newest
          ? [{ job: j.id, version: newest.version, from: j.professional_name ?? j.title }]
          : [];
      }),
    );
    setOurs(found.flat());
  }, [roomId, fetcher]);
  // Read from the server when the page opens; the answers set the state.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => void readRoom(), [readRoom]);

  const ask = async (all: QuoteLineIn[]): Promise<QuoteCheckResult | null> => {
    setBusy(true);
    setError(null);
    const r = await memberFetch(
      `/home-rooms/${roomId}/quotation-check`,
      QuoteCheckResult,
      { method: 'POST', body: { version, lines: all } },
      fetcher,
    );
    setBusy(false);
    if (r.ok) return r.data;
    setError('The quotation could not be read just now. Your lines are still here. Try again.');
    return null;
  };

  const take = async (all: QuoteLineIn[]) => {
    if (!all.length) return setError('Paste at least one line of the quotation.');
    if (all.length > QUOTE_CHECK_LINES_MAX)
      return setError(
        `This quotation has ${all.length} lines. Paste up to ${QUOTE_CHECK_LINES_MAX}.`,
      );
    const r = await ask(all);
    if (!r) return;
    const by = new Map(r.guesses.map((g) => [g.line, g.is]));
    setGuessed(new Set(by.keys()));
    setLines(all.map((l) => ({ ...l, is: by.get(l.id) ?? null })));
    setResult(null);
    top.current?.focus();
  };
  const takeOurs = async (s: Sent) => {
    setBusy(true);
    setError(null);
    const r = await memberFetch(`/projects/${s.job}/estimates/${s.version}`, Estimate, {}, fetcher);
    setBusy(false);
    if (!r.ok) return setError('That quotation could not be opened. Paste its lines instead.');
    await take(
      r.data.lines.map((l) => {
        const sp = l.spec;
        const size = [sp?.width_mm, sp?.height_mm, sp?.depth_mm];
        const said = [
          l.label,
          ...['W', 'H', 'D'].flatMap((k, i) => (size[i] ? [`${size[i]} mm ${k}`] : [])),
          sp?.material_label,
          sp?.finish,
          sp?.note,
        ];
        return {
          id: String(l.line_no),
          text: said.filter(Boolean).join(', ').slice(0, 700),
          quantity: Number(l.quantity),
          unit: l.unit,
          amount_paise: l.amount_paise,
          is: null,
        };
      }),
    );
  };
  const compare = async () => {
    const r = lines && (await ask(lines));
    if (!r) return;
    if (back) {
      setResult(r);
      setBack(null);
    } else setBack({ groups: readBack(r.pieces, lines), of: r });
    window.scrollTo({ top: 0 });
    top.current?.focus();
  };
  const say = (id: string, is: QuoteLineIs | null) => {
    setLines((all) => all!.map((l) => (l.id === id ? { ...l, is } : l)));
    setGuessed((g) => new Set([...g].filter((x) => x !== id)));
  };

  if (shut)
    return (
      <RoomShut
        why={shut}
        next={`/studio/room/quotation?room=${roomId}`}
        onAgain={() => void readRoom()}
      />
    );
  const problem = error ? (
    <p className={room.look} role="alert">
      {error}
    </p>
  ) : null;
  const home = (
    <a className={room.link} href={`/studio/room?room=${roomId}`}>
      Back to my room
    </a>
  );
  const open = lines?.filter((l) => !l.is).length ?? 0;
  return (
    <div className={styles.page}>
      <header>
        <h1 ref={top} tabIndex={-1}>
          {result
            ? 'Your quotation beside your plan'
            : back
              ? 'Read your answers once'
              : 'Check a quotation'}
        </h1>
        <p>
          {result
            ? `Compared with version ${version} of your room. Tatva does not say whether a price is fair.`
            : back
              ? 'These are your lines, by what you said they are for. One wrong answer can make a piece look missing or right when it is not. Tatva cannot tell, so please read them.'
              : lines
                ? 'Say what each line is for. Tatva has guessed some: correct any that is wrong. Only your answers are used.'
                : 'See what your quotation covers of the room you planned, what differs and what is left out.'}
        </p>
      </header>

      {result && lines ? (
        <Result result={result} lines={lines} />
      ) : back && lines ? (
        back.groups.map((g) => (
          <section key={g.key} aria-label={g.title} className={styles.piece}>
            <h2>{g.title}</h2>
            <p>{g.ask}</p>
            <ul className={styles.lines}>
              {g.lines.map(({ id }) => (
                <LineAsk
                  key={id}
                  line={lines.find((l) => l.id === id)!}
                  look={back.of.look_again.filter((x) => x.line === id).map(lookText)}
                  guessed={guessed.has(id)}
                  onSay={(is) => say(id, is)}
                />
              ))}
            </ul>
          </section>
        ))
      ) : lines ? (
        <ul className={styles.lines} aria-label="Lines of the quotation">
          {lines.map((l) => (
            <LineAsk
              key={l.id}
              line={l}
              guessed={guessed.has(l.id)}
              onSay={(is) => say(l.id, is)}
            />
          ))}
        </ul>
      ) : (
        <section aria-label="The quotation">
          {ours.length ? (
            <ul className={styles.have}>
              {ours.map((s) => (
                <li key={s.job}>
                  <span>
                    <span className={styles.strong}>Quotation from {s.from}</span>
                    <span className={room.quiet}>Version {s.version}, in this project</span>
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busy || version === null}
                    aria-label={`Use the quotation from ${s.from}`}
                    onClick={() => void takeOurs(s)}
                  >
                    Use this one
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
          <TextAreaField
            label="Paste the quotation, one item on each line"
            helper="Copy it from a message, a PDF or a sheet. Nothing you paste is kept."
            rows={10}
            // Not controlled: a paste made while the page still loads must not be lost.
            ref={box}
            name="quotation"
            defaultValue={text}
          />
        </section>
      )}
      {problem}
      <div className={styles.row}>
        {result ? (
          <Button variant="secondary" onClick={() => setResult(null)}>
            Change what a line is for
          </Button>
        ) : lines ? (
          <Button loading={busy} loadingLabel="Comparing" onClick={() => void compare()}>
            {back ? 'I have read them. Show the result' : 'Compare with my plan'}
          </Button>
        ) : (
          <Button
            loading={busy}
            loadingLabel="Reading"
            disabled={version === null}
            onClick={() => {
              const pasted = box.current?.value ?? '';
              setText(pasted);
              void take(linesFrom(pasted));
            }}
          >
            Read the lines
          </Button>
        )}
        {lines ? (
          <button
            type="button"
            className={room.link}
            onClick={() => {
              setLines(null);
              setBack(null);
              setResult(null);
              setError(null);
            }}
          >
            Use another quotation
          </button>
        ) : null}
        {home}
      </div>
      {lines && !result && !back && open ? (
        <p className={room.quiet}>
          {open === 1 ? 'One line has' : `${open} lines have`} no answer yet. You can leave a line
          open, and then nothing is called missing.
        </p>
      ) : null}
    </div>
  );
}

/** A line whose words do not seem to fit the answer, as a question. */
const lookText = (x: QuoteCheckResult['look_again'][number]) =>
  x.why === 'left_out'
    ? 'Does it say that something is not included?'
    : x.things[0] === 'other'
      ? 'Is it for something that is not in your plan?'
      : `Does it include the ${x.things.map((t) => QUOTED_THING_LABEL[t].toLowerCase()).join(' and the ')}?`;

const OPTIONS: QuotedThing[] = [...PIECES, 'other', 'not_work'];

function LineAsk({
  line,
  look = [],
  guessed,
  onSay,
}: {
  line: QuoteLineIn;
  /** Questions about the present answer. */
  look?: string[];
  guessed: boolean;
  onSay: (is: QuoteLineIs | null) => void;
}) {
  const [many, setMany] = useState(false);
  const things = line.is?.things ?? [];
  const value = many ? 'many' : valueOf(line.is);
  const known = [...OPTIONS, ...PIECES.map((p) => `-${p}`), '', 'many'];
  return (
    <li>
      <p>
        <span className={styles.strong}>{line.text}</span>
        <span className={room.quiet}>
          {[
            line.quantity === null ? null : `${line.quantity} ${line.unit ?? ''}`.trim(),
            line.amount_paise === null ? 'No amount read' : money(line.amount_paise),
          ]
            .filter(Boolean)
            .join(', ')}
        </span>
        {look.map((q) => (
          <span key={q} className={styles.question}>
            {q}
          </span>
        ))}
      </p>
      <div>
        <SelectField
          label="What is this line for?"
          helper={guessed ? 'Tatva’s guess. Check it.' : undefined}
          value={value}
          onChange={(e) => {
            const v = e.target.value;
            setMany(v === 'many');
            onSay(v === 'many' ? null : isOf(v));
          }}
        >
          <option value="">Not sure</option>
          <optgroup label="It is for">
            {OPTIONS.map((t) => (
              <option key={t} value={t}>
                {QUOTED_THING_LABEL[t]}
              </option>
            ))}
            {known.includes(value) ? null : <option value={value}>{labelOf(line.is!)}</option>}
            <option value="many">More than one piece</option>
          </optgroup>
          <optgroup label="It says this is not included">
            {PIECES.map((t) => (
              <option key={t} value={`-${t}`}>
                {labelOf({ things: [t], left_out: true })}
              </option>
            ))}
          </optgroup>
        </SelectField>
        {many ? (
          <fieldset className={styles.many}>
            <legend>Which pieces?</legend>
            {PIECES.map((t) => (
              <CheckboxField
                key={t}
                label={QUOTED_THING_LABEL[t]}
                checked={things.includes(t)}
                onChange={(e) => {
                  const next = e.target.checked ? [...things, t] : things.filter((x) => x !== t);
                  onSay(next.length ? { things: next, left_out: false } : null);
                }}
              />
            ))}
          </fieldset>
        ) : null}
      </div>
    </li>
  );
}

function Result({ result: r, lines }: { result: QuoteCheckResult; lines: QuoteLineIn[] }) {
  const words = new Map(lines.map((l) => [l.id, l]));
  const list = (ids: string[]) => (
    <ul className={styles.plainList}>
      {ids.map((id) => {
        const l = words.get(id)!;
        return (
          <li key={id}>
            {l.text}
            {l.amount_paise === null ? '' : `, ${money(l.amount_paise)}`}
          </li>
        );
      })}
    </ul>
  );
  const pieces = [...r.pieces].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state));
  return (
    <>
      {r.not_checked.length ? (
        <section className={room.look} aria-labelledby="qc-open">
          <h2 id="qc-open">Not checked</h2>
          <p>
            You did not say what these lines are for, so nothing is called missing. Say it, or ask
            the firm.
          </p>
          {list(r.not_checked)}
        </section>
      ) : null}
      {r.look_again.length ? (
        <section className={room.look} aria-labelledby="qc-again">
          <h2 id="qc-again">Look again at these lines</h2>
          <p>
            Their words do not seem to fit what you said they are for. If a line is wrong, the
            result below is wrong too.
          </p>
          <ul className={styles.plainList}>
            {r.look_again.map((x) => (
              <li key={`${x.line}-${x.why}`}>
                <span className={styles.strong}>{words.get(x.line)!.text}</span> {lookText(x)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {pieces.map((p) => (
        <section key={p.piece} aria-label={p.piece} data-state={p.state} className={styles.piece}>
          <div>
            <h2>{p.piece}</h2>
            <p className={styles.state}>{stateOf(p)}</p>
          </div>
          {p.lines.length ? list(p.lines) : null}
          {p.state === 'missing' && r.extra.length ? (
            <p>
              Before you rely on this, check that it is not one of the lines below that you put
              under something not in your plan.
            </p>
          ) : null}
          {p.facts.length ? (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">What</th>
                  <th scope="col">Your plan</th>
                  <th scope="col">Quotation</th>
                  <th scope="col">Compared</th>
                </tr>
              </thead>
              <tbody>
                {p.facts.map((f) => (
                  <tr key={f.what} data-state={f.state}>
                    <th scope="row">{f.what}</th>
                    <td data-label="Your plan">{f.plan}</td>
                    <td data-label="Quotation">{f.quotation ?? 'Nothing found'}</td>
                    <td data-label="Compared">{FACT[f.state]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
          {p.quotation_paise === null ? null : (
            <p className={room.quiet}>
              Quotation {money(p.quotation_paise)}, as written. Your plan {money(p.plan_paise)}{' '}
              before GST, at example rates that are not market prices.
            </p>
          )}
        </section>
      ))}
      {r.extra.length ? (
        <section aria-labelledby="qc-extra">
          <h2 id="qc-extra">On the quotation, not in your plan</h2>
          {list(r.extra)}
        </section>
      ) : null}
      {r.ask_about.length ? (
        <section aria-labelledby="qc-ask">
          <h2 id="qc-ask">Ask whether these are included</h2>
          <p>Your plan does not price them, and they were not found on the quotation.</p>
          <ul className={styles.plainList}>
            {r.ask_about.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
