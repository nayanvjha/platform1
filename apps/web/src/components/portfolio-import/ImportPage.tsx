'use client';

import {
  type ImportableJob,
  type ImportableJobPhoto,
  PORTFOLIO_AREA_MAX,
  PORTFOLIO_AREA_MIN,
  PORTFOLIO_BUDGET_LABELS,
  PORTFOLIO_SCOPE_LABELS,
  PORTFOLIO_SCOPE_MAX,
  type PortfolioJobFacts,
  type PortfolioScope,
  type ProBudgetBand,
} from '@tatva/contracts';
import { useCallback, useEffect, useState } from 'react';
import styles from '../plan-studio/studio.module.css';
import mine from './portfolio-import.module.css';
import { importApi } from './portfolio-import-client';
import { IMPORT_COPY, refusalWords, shortDay, STAGE_LINE } from './portfolio-import-copy';

/**
 * HZ-04 (web): a professional imports a handed-over or closed job into their portfolio: choose the
 * job, choose the photos (none chosen for them), name it, import. Then the project facts and the ask
 * to the client. Behind `mvx_portfolio_import`: every route answers 404 while it is off, read here as
 * "not open yet". Publishing is done from the Tatva app once the client agreed.
 * TODO(UX-03): replace the plain states with the shared states kit.
 */
type Phase =
  | { at: 'jobs' }
  | { at: 'photos'; job: ImportableJob }
  | { at: 'done'; projectId: string; jobId: string };

export function ImportPage() {
  const [phase, setPhase] = useState<Phase>({ at: 'jobs' });
  return (
    <main className={styles.accountPage} data-testid="portfolio-import">
      <h1 className={styles.display}>{IMPORT_COPY.title}</h1>
      <p className={styles.muted}>{IMPORT_COPY.intro}</p>
      {phase.at === 'jobs' ? (
        <JobStep onPick={(job) => setPhase({ at: 'photos', job })} />
      ) : phase.at === 'photos' ? (
        <PhotoStep
          job={phase.job}
          onBack={() => setPhase({ at: 'jobs' })}
          onDone={(projectId) => setPhase({ at: 'done', projectId, jobId: phase.job.id })}
        />
      ) : (
        <FactsStep projectId={phase.projectId} jobId={phase.jobId} />
      )}
    </main>
  );
}

function Unavailable({ signedOut }: { signedOut: boolean }) {
  return signedOut ? (
    <p>
      {IMPORT_COPY.signIn} <a href="/sign-in?next=/account/portfolio-import">Sign in</a>
    </p>
  ) : (
    <p data-testid="import-unavailable">{IMPORT_COPY.notAvailable}</p>
  );
}

function JobStep({ onPick }: { onPick: (j: ImportableJob) => void }) {
  const [state, setState] = useState<
    'loading' | 'failed' | 'off' | 'signedout' | { jobs: ImportableJob[] }
  >('loading');
  const load = useCallback(async () => {
    setState('loading');
    const r = await importApi.jobs();
    if (r.ok) setState({ jobs: r.data.data });
    else if (r.status === 404 || r.status === 403) setState('off');
    else if (r.status === 401) setState('signedout');
    else setState('failed');
  }, []);
  useEffect(() => {
    // load() changes state only after its first await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (state === 'loading') return <p className={styles.muted}>Loading</p>;
  if (state === 'off' || state === 'signedout')
    return <Unavailable signedOut={state === 'signedout'} />;
  if (state === 'failed')
    return (
      <div role="alert">
        <p className={styles.error}>{IMPORT_COPY.loadFailed}</p>
        <button type="button" className={styles.btn} onClick={() => void load()}>
          Try again
        </button>
      </div>
    );
  return (
    <section aria-labelledby="pick-job">
      <h2 id="pick-job">{IMPORT_COPY.pickJobTitle}</h2>
      <p className={styles.muted}>{IMPORT_COPY.pickJobIntro}</p>
      {state.jobs.length === 0 ? (
        <div data-testid="import-no-jobs">
          <h3>{IMPORT_COPY.noJobsTitle}</h3>
          <p className={styles.muted}>{IMPORT_COPY.noJobsBody}</p>
        </div>
      ) : (
        <ul className={styles.list} aria-label="Finished jobs">
          {state.jobs.map((j) => (
            <li key={j.id}>
              <button
                type="button"
                className={mine.jobBtn}
                data-testid={`import-job-${j.id}`}
                onClick={() => onPick(j)}
              >
                <strong>{j.title}</strong>
                <span className={styles.muted}>
                  {IMPORT_COPY.jobMeta(j.city, shortDay(j.closed_at), j.photo_count)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PhotoStep({
  job,
  onBack,
  onDone,
}: {
  job: ImportableJob;
  onBack: () => void;
  onDone: (projectId: string) => void;
}) {
  const [photos, setPhotos] = useState<ImportableJobPhoto[] | 'loading' | 'failed'>('loading');
  const [chosen, setChosen] = useState<string[]>([]);
  const [title, setTitle] = useState(job.title.length >= 3 ? job.title : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setPhotos('loading');
    const r = await importApi.photos(job.id);
    setPhotos(r.ok ? r.data.data : 'failed');
  }, [job.id]);
  useEffect(() => {
    // load() changes state only after its first await.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const toggle = (id: string) =>
    setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const list = Array.isArray(photos) ? photos : [];
  const canRun = chosen.length > 0 && title.trim().length >= 3 && !busy;

  async function run() {
    setBusy(true);
    setError(null);
    const r = await importApi.import({
      job_id: job.id,
      image_file_ids: chosen,
      ...(title.trim().length >= 3 ? { title: title.trim() } : {}),
    });
    setBusy(false);
    if (r.ok) onDone(r.data.portfolio_project_id);
    else setError(refusalWords(r.details));
  }

  return (
    <section aria-labelledby="pick-photos">
      <button type="button" className={styles.btnGhost} onClick={onBack}>
        {IMPORT_COPY.back}
      </button>
      <h2 id="pick-photos">{IMPORT_COPY.pickPhotosTitle}</h2>
      <p className={styles.muted}>{IMPORT_COPY.pickPhotosIntro}</p>
      {photos === 'loading' ? <p className={styles.muted}>Loading</p> : null}
      {photos === 'failed' ? (
        <div role="alert">
          <p className={styles.error}>{IMPORT_COPY.photosLoadFailed}</p>
          <button type="button" className={styles.btn} onClick={() => void load()}>
            Try again
          </button>
        </div>
      ) : null}
      {Array.isArray(photos) && list.length === 0 ? <p>{IMPORT_COPY.noPhotos}</p> : null}
      {list.length > 0 ? (
        <>
          <p aria-live="polite" data-testid="import-counter">
            {IMPORT_COPY.counter(chosen.length, list.length)}
          </p>
          <ul className={mine.grid} aria-label="Job photos">
            {list.map((p, i) => {
              const on = chosen.includes(p.file_id);
              return (
                <li key={p.file_id}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    aria-label={IMPORT_COPY.photoLabel(i + 1, list.length)}
                    className={`${mine.tile} ${on ? mine.tileOn : ''}`}
                    data-testid={`import-photo-${p.file_id}`}
                    onClick={() => toggle(p.file_id)}
                  >
                    {p.thumb_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.thumb_url} alt="" />
                    ) : null}
                    <span className={`${mine.tick} ${on ? mine.tickOn : ''}`} aria-hidden="true">
                      {on ? '✓' : ''}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
      <label className={styles.field}>
        <span>{IMPORT_COPY.titleLabel}</span>
        <input
          className={styles.input}
          value={title}
          maxLength={80}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      {error ? (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      ) : null}
      <button
        type="button"
        className={`${styles.btnPrimary} ${styles.btnLg}`}
        disabled={!canRun}
        onClick={() => void run()}
        data-testid="import-run"
      >
        {busy
          ? 'Importing'
          : chosen.length > 0
            ? IMPORT_COPY.importButton(chosen.length)
            : IMPORT_COPY.chooseFirst}
      </button>
    </section>
  );
}

const BANDS = Object.keys(PORTFOLIO_BUDGET_LABELS) as ProBudgetBand[];
const SCOPES = Object.keys(PORTFOLIO_SCOPE_LABELS) as PortfolioScope[];

function FactsStep({ projectId, jobId }: { projectId: string; jobId: string }) {
  const [facts, setFacts] = useState<PortfolioJobFacts | null | 'failed'>(null);
  const [area, setArea] = useState('');
  const [band, setBand] = useState<ProBudgetBand | null>(null);
  const [scope, setScope] = useState<PortfolioScope[]>([]);
  const [areaError, setAreaError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const apply = useCallback((f: PortfolioJobFacts) => {
    setFacts(f);
    setArea(f.area_sqft === null ? '' : String(f.area_sqft));
    setBand(f.budget_band);
    setScope(f.scope);
  }, []);
  useEffect(() => {
    let live = true;
    void importApi.facts(projectId).then((r) => {
      if (!live) return;
      if (r.ok) apply(r.data);
      else setFacts('failed');
    });
    return () => {
      live = false;
    };
  }, [projectId, apply]);

  if (facts === null) return <p className={styles.muted}>Loading</p>;
  if (facts === 'failed') return <p className={styles.error}>{IMPORT_COPY.loadFailed}</p>;

  async function save() {
    setNote(null);
    setError(null);
    const t = area.trim();
    const n = t === '' ? null : Number(t);
    if (n !== null && (!Number.isInteger(n) || n < PORTFOLIO_AREA_MIN || n > PORTFOLIO_AREA_MAX)) {
      setAreaError(IMPORT_COPY.areaHint);
      return;
    }
    setAreaError(null);
    const r = await importApi.patchFacts(projectId, { area_sqft: n, budget_band: band, scope });
    if (r.ok) {
      apply(r.data);
      setNote(IMPORT_COPY.saved);
    } else setError(refusalWords(r.details));
  }

  async function ask() {
    setNote(null);
    setError(null);
    const r = await importApi.ask(projectId, jobId);
    if (!r.ok) {
      setError(r.status === 404 ? 'Asking your client is not open yet.' : refusalWords(r.details));
      return;
    }
    const again = await importApi.facts(projectId);
    if (again.ok) apply(again.data);
    setNote(IMPORT_COPY.asked);
  }

  const toggleScope = (s: PortfolioScope) =>
    setScope((c) =>
      c.includes(s) ? c.filter((x) => x !== s) : c.length >= PORTFOLIO_SCOPE_MAX ? c : [...c, s],
    );
  const stage = STAGE_LINE[facts.consent_stage];
  const canAsk = facts.consent_stage === 'not_asked' || facts.consent_stage === 'stale';

  return (
    <section aria-labelledby="facts-h" data-testid="import-facts">
      <h2 id="facts-h">{IMPORT_COPY.importedTitle}</h2>
      <p className={styles.muted}>{IMPORT_COPY.importedBody}</p>
      {facts.done_on_tatva ? <span className={mine.pill}>{IMPORT_COPY.doneOnTatva}</span> : null}
      <h3>{IMPORT_COPY.factsTitle}</h3>
      <label className={styles.field}>
        <span>{IMPORT_COPY.areaLabel}</span>
        <input
          className={`${styles.input} ${areaError ? styles.inputError : ''}`}
          inputMode="numeric"
          value={area}
          aria-invalid={areaError ? true : undefined}
          aria-describedby="area-hint"
          onChange={(e) => setArea(e.target.value.replace(/[^\d]/g, ''))}
        />
        <span id="area-hint" className={areaError ? styles.error : styles.caption}>
          {IMPORT_COPY.areaHint}
        </span>
      </label>
      <fieldset className={mine.chips}>
        <legend>{IMPORT_COPY.budgetLabel}</legend>
        {BANDS.map((b) => (
          <button
            key={b}
            type="button"
            aria-pressed={band === b}
            className={`${mine.chip} ${band === b ? mine.chipOn : ''}`}
            onClick={() => setBand(band === b ? null : b)}
          >
            {PORTFOLIO_BUDGET_LABELS[b]}
          </button>
        ))}
      </fieldset>
      <fieldset className={mine.chips}>
        <legend>{IMPORT_COPY.scopeLabel}</legend>
        {SCOPES.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={scope.includes(s)}
            className={`${mine.chip} ${scope.includes(s) ? mine.chipOn : ''}`}
            onClick={() => toggleScope(s)}
          >
            {PORTFOLIO_SCOPE_LABELS[s]}
          </button>
        ))}
      </fieldset>
      <div>
        <button type="button" className={styles.btnPrimary} onClick={() => void save()}>
          {IMPORT_COPY.save}
        </button>
      </div>
      <h3>Client permission</h3>
      {stage ? <p data-testid="import-stage">{stage}</p> : null}
      <div>
        <button
          type="button"
          className={styles.btn}
          disabled={!canAsk}
          onClick={() => void ask()}
          data-testid="import-ask"
        >
          {IMPORT_COPY.askClient}
        </button>
      </div>
      {note ? (
        <p role="status" data-testid="import-note">
          {note}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      ) : null}
    </section>
  );
}
