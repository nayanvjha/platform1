import {
  AI_ACCEPTANCE,
  AI_JUDGED,
  AI_JUDGED_BY_RATERS,
  type AdminEvalComparison,
  type AdminEvalComparisonRow,
  type AdminEvalRound,
  type AiJudged,
  type AiVerdict,
} from '@tatva/contracts';
import { ButtonLink } from '@/components/ui/Button';
import { Banner, StatusPill } from '@/components/ui/Status';
import { msText, paiseText, percentText } from '@/lib/ai-admin-model';
import { shortDate } from '@/lib/admin-list';
import styles from './eval.module.css';

/** AI-11 (section 6) comparison words. */
export const COMPARE_COPY = {
  title: 'Model comparison',
  failed: "We couldn't load the model comparison.",
  empty: 'No evaluation run yet',
  emptyLine:
    'Rounds appear here after the room eval harness stores a run. A real run needs a spend approval first.',
  reportOnly: 'Report only',
  reportOnlyLine:
    'These results change nothing by themselves. A super admin changes the model in Tatva AI settings, with a reason.',
  measured: 'Tatva AI concept, not measured',
  notEnough: 'Not enough ratings',
  noData: 'Not measured',
  hidden:
    'The models stay hidden until you have rated every picture and pair of this round. Rate the pictures first: a pair shows the brief, which can name the style.',
  noPictures: 'This round stored no pictures, so nobody can rate it.',
  fake: 'Fake adapter (test only)',
  none: 'No candidate passes everything. Keep the current model.',
  waiting: 'Some candidates still need raters, so none is recommended yet.',
  recommended: (name: string) => `Cheapest that passes everything: ${name}`,
  rate: 'Rate pictures',
  pairs: 'Compare pairs',
  left: (n: number) => `${n} ${n === 1 ? 'picture' : 'pictures'} left for you`,
  details: (name: string) => `Figures for ${name}`,
} as const;

/** The judged acceptance figures by name: quality, openings, style, reliability, time and cost. */
const [QUALITY, OPENINGS, STYLE, RELIABLE, TIME, COST] = AI_JUDGED;

const LABEL: Record<AiJudged, string> = {
  [QUALITY]: 'Picture quality',
  [OPENINGS]: 'Windows and doors kept',
  [STYLE]: 'Style recognised',
  [RELIABLE]: 'Picture or a clear failure',
  [TIME]: 'Time to the picture',
  [COST]: 'Cost of a picture',
};

/**
 * PASS, FAIL or no verdict (`rated`: because raters are missing), always with an icon and words,
 * never colour alone.
 */
export function VerdictChip({ verdict, rated }: { verdict: AiVerdict; rated: boolean }) {
  if (verdict === 'PASS') return <StatusPill tone="success" icon="status-success" label="PASS" />;
  if (verdict === 'FAIL') return <StatusPill tone="danger" icon="status-danger" label="FAIL" />;
  return (
    <StatusPill
      tone="neutral"
      icon="status-pending"
      label={rated ? COMPARE_COPY.notEnough : COMPARE_COPY.noData}
    />
  );
}

export function ResultChip({ result }: { result: AdminEvalComparisonRow['result'] }) {
  return (
    <VerdictChip
      verdict={result === 'pass' ? 'PASS' : result === 'fail' ? 'FAIL' : 'NO DATA'}
      rated={result === 'not_enough_ratings'}
    />
  );
}

interface Figure {
  value: string;
  target: string;
  /** How far along its scale the figure is, 0 to 1; null draws no bar. */
  bar: number | null;
}

/** One figure in words with its target, and its bar. */
export function figureOf(q: AiJudged, s: AdminEvalComparisonRow['stats']): Figure {
  const Q = AI_ACCEPTANCE;
  switch (q) {
    case QUALITY:
      return {
        value: `${s.median_rating === null ? 'No rating' : `Median ${s.median_rating} of 5`}, ${s.rated_one_by_two} rated 1 by two people`,
        target: `At least ${Q[q].median_rating_min}, none rated 1 by two people`,
        bar: s.median_rating === null ? null : s.median_rating / 5,
      };
    case OPENINGS:
      return {
        value: `${s.openings_moved} of ${s.outputs} flagged by a rater. Compared by code: ${s.openings_checked ?? 0} of ${s.outputs}`,
        target: 'None moved or removed',
        bar: s.outputs ? 1 - Math.min(1, s.openings_moved / s.outputs) : null,
      };
    case STYLE:
      return {
        value:
          s.style_pictures === 0
            ? 'No picture of this round asks for one style'
            : `${percentText(s.style_identified_rate)} of the pictures with a style question${s.style_pictures === undefined ? '' : ` (${s.style_pictures})`}`,
        target: `At least ${percentText(Q[q].style_identified_min)}`,
        bar: s.style_identified_rate,
      };
    case RELIABLE:
      return {
        value: `${percentText(s.reliability_rate)}, ${s.failed ?? 0} failed, ${s.silent_failures} without a reason`,
        target: `At least ${percentText(Q[q].reliability_min)}, none without a reason`,
        bar: s.reliability_rate,
      };
    case TIME:
      return {
        value: `Median ${msText(s.p50_ms)}, slowest 5% from ${msText(s.p95_ms)}`,
        target: `At most ${msText(Q[q].p50_ms_max)} and ${msText(Q[q].p95_ms_max)}`,
        bar: s.p95_ms === null ? null : Math.min(1, s.p95_ms / Q[q].p95_ms_max),
      };
    case COST:
      return {
        value: `${paiseText(s.mean_cost_paise)} on average`,
        target: `At most ${paiseText(Q[q].mean_cost_paise_max)}, an estimate until it is decided`,
        bar:
          s.mean_cost_paise === null
            ? null
            : Math.min(1, s.mean_cost_paise / Q[q].mean_cost_paise_max),
      };
  }
}

function CandidateDetail({ row }: { row: AdminEvalComparisonRow }) {
  return (
    <details className={styles.detail}>
      <summary>{COMPARE_COPY.details(row.stats.candidate)}</summary>
      <p className={styles.line}>
        {row.provider}, {row.model_id}. {COMPARE_COPY.measured}.
      </p>
      <ul className={styles.criteria}>
        {AI_JUDGED.map((q) => {
          const f = figureOf(q, row.stats);
          return (
            <li key={q} className={styles.criterion}>
              <span className={styles.criterionName}>{LABEL[q]}</span>
              <VerdictChip
                verdict={row.verdicts[q]}
                rated={AI_JUDGED_BY_RATERS.includes(q) && row.result === 'not_enough_ratings'}
              />
              <span>{f.value}</span>
              {f.bar === null ? null : (
                <progress className={styles.bar} max={1} value={f.bar} aria-hidden="true" />
              )}
              <span className={styles.caption}>{f.target}</span>
            </li>
          );
        })}
        <li className={styles.criterion}>
          <span className={styles.criterionName}>Room lines kept (report only)</span>
          <span>{percentText(row.stats.structure_pass_rate)}</span>
        </li>
      </ul>
    </details>
  );
}

function Round({ round }: { round: AdminEvalRound }) {
  const title = `Round of ${shortDate(round.created_at)}`;
  return (
    <section className={styles.round} aria-label={title}>
      <h2 className="t-title-2">{title}</h2>
      <p className={styles.line}>
        {round.set_version}. {round.real ? COMPARE_COPY.measured : COMPARE_COPY.fake}.{' '}
        {round.pictures === 0 ? COMPARE_COPY.noPictures : COMPARE_COPY.left(round.pictures_left)}
      </p>
      {round.state === 'hidden' ? (
        <p className={styles.line}>{COMPARE_COPY.hidden}</p>
      ) : (
        <>
          <div className={styles.scroll}>
            <table className={styles.table}>
              <caption className={styles.label}>Candidates of this round</caption>
              <thead>
                <tr>
                  <th scope="col">Candidate</th>
                  <th scope="col">Result</th>
                  <th scope="col">Pictures made</th>
                  <th scope="col">Median rating</th>
                  <th scope="col">Raters on each picture</th>
                  <th scope="col">Median time</th>
                  <th scope="col">Cost of a picture</th>
                </tr>
              </thead>
              <tbody>
                {round.candidates.map((c) => (
                  <tr key={c.stats.candidate}>
                    <th scope="row">{c.stats.candidate}</th>
                    <td>
                      <ResultChip result={c.result} />
                    </td>
                    <td>
                      {c.stats.outputs} of {c.stats.outputs + (c.stats.failed ?? 0)}
                    </td>
                    <td>{c.stats.median_rating ?? COMPARE_COPY.noData}</td>
                    <td>
                      {c.stats.min_raters ?? 0} of {AI_ACCEPTANCE[QUALITY].raters_per_image}
                    </td>
                    <td>{msText(c.stats.p50_ms)}</td>
                    <td>{paiseText(c.stats.mean_cost_paise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {round.candidates.map((c) => (
            <CandidateDetail key={c.stats.candidate} row={c} />
          ))}
          <p className={styles.line}>
            {round.recommended
              ? COMPARE_COPY.recommended(round.recommended)
              : round.pictures > 0 &&
                  round.candidates.some((c) => c.result === 'not_enough_ratings')
                ? COMPARE_COPY.waiting
                : COMPARE_COPY.none}
          </p>
        </>
      )}
      {round.pictures === 0 ? null : (
        <div className={styles.actions}>
          <ButtonLink href={`/ai/eval/${round.eval_run_id}/pictures`} size="sm" variant="primary">
            {COMPARE_COPY.rate}
          </ButtonLink>
          <ButtonLink href={`/ai/eval/${round.eval_run_id}`} size="sm" variant="secondary">
            {COMPARE_COPY.pairs}
          </ButtonLink>
        </div>
      )}
    </section>
  );
}

/** AI-11 (FR-5, section 6): every round's candidates against the acceptance figures. */
export function ModelComparison({ data }: { data: AdminEvalComparison }) {
  if (data.rounds.length === 0)
    return (
      <section className={styles.review} aria-label={COMPARE_COPY.title}>
        <h2 className="t-title-2">{COMPARE_COPY.empty}</h2>
        <p className={styles.line}>{COMPARE_COPY.emptyLine}</p>
      </section>
    );
  return (
    <div className={styles.review}>
      <Banner
        tone="info"
        live={false}
        title={COMPARE_COPY.reportOnly}
        message={COMPARE_COPY.reportOnlyLine}
      />
      {data.rounds.map((r) => (
        <Round key={r.eval_run_id} round={r} />
      ))}
    </div>
  );
}
