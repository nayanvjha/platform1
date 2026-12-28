'use client';

import {
  CategoryList,
  LocalityList,
  PersonName,
  RegistrationState,
  StyleList,
  type Category,
  type Locality,
  type ProBudgetBand,
  type Style,
  type TravelLimitKm,
  type WorkLanguage,
} from '@tatva/contracts';
import { tradeMatches } from '@tatva/core';
import { Button } from '@tatva/ui-web/ui/Button';
import { Field } from '@tatva/ui-web/ui/Field';
import { Banner } from '@tatva/ui-web/ui/Status';
import { Skeleton } from '@tatva/ui-web/ui/Skeleton';
import { useOnline } from '@tatva/ui-web/ui/useOnline';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { memberFetch, type MemberResult } from '@/lib/member-api';
import {
  BUDGET_BANDS,
  LANGUAGES,
  MAX_SERVICE_AREAS,
  MAX_STYLE_TAGS,
  PRO_REGISTER_PATH,
  TRADE_COPY,
  TRAVEL_LIMITS,
  WEB_STEPS,
  changedDetails,
  detailErrors,
  pincodeProblem,
  readProDetails,
  readRegistration,
  readWaitingChanges,
  resumeStep,
  addProfessionalRole,
  saveAccountName,
  saveProblemText,
  stepToShow,
  toggled,
  waitingText,
  type ProDetails,
} from '@/lib/pro-registration';
import { signInHref } from '@/components/sharing/return-path';
import styles from './pro-registration.module.css';

/**
 * HZ-01 (FR-9): professional registration on the web, six screens that save as you go and resume
 * on the step you left (the address carries `?step=`). Same rules and words as the phone. All of
 * it is self-declared. Native inputs only, so the keyboard works without any script.
 */
type Load =
  | { kind: 'loading' }
  | { kind: 'signed_out' | 'needs_role' | 'off' | 'failed' }
  | { kind: 'ready'; state: RegistrationState | null };

type Lists = { categories: Category[]; localities: Locality[]; styles: Style[] };

export function ProRegistration({ initialStep }: { initialStep?: string }) {
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const [lists, setLists] = useState<Lists | null>(null);
  const [details, setDetails] = useState<ProDetails | null>(null);
  const [waiting, setWaiting] = useState<string[]>([]);
  const [step, setStep] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let live = true;
    void (async () => {
      const [reg, cats, locs, sty] = await Promise.all([
        readRegistration(),
        // Every trade on offer, not only those a homeowner can find somebody in today (D-P8-62).
        memberFetch('/taxonomy/categories', CategoryList),
        memberFetch('/locations', LocalityList),
        memberFetch('/taxonomy/styles', StyleList),
      ]);
      if (!live) return;
      if (
        reg.kind === 'signed_out' ||
        reg.kind === 'needs_role' ||
        reg.kind === 'off' ||
        reg.kind === 'failed'
      )
        return setLoad({ kind: reg.kind });
      if (!cats.ok || !locs.ok || !sty.ok) return setLoad({ kind: 'failed' });
      setLists({ categories: cats.data.data, localities: locs.data.data, styles: sty.data.data });
      const state = reg.kind === 'ready' ? reg.state : null;
      const saved = state ? await readProDetails() : null;
      if (!live) return;
      setDetails(saved);
      setStep(
        !state ? 1 : initialStep ? stepToShow(initialStep, state.next_step) : resumeStep(state),
      );
      setLoad({ kind: 'ready', state });
    })();
    return () => {
      live = false;
    };
  }, [attempt, initialStep]);

  // Asked again on each step: a save on the step before may have sent a change for review.
  useEffect(() => {
    if (load.kind !== 'ready' || !load.state) return;
    let live = true;
    void readWaitingChanges().then((fields) => {
      if (live) setWaiting(fields);
    });
    return () => {
      live = false;
    };
  }, [load, step]);

  const go = useCallback((n: number) => {
    setStep(n);
    window.history.replaceState(null, '', `${PRO_REGISTER_PATH}?step=${n}`);
    requestAnimationFrame(() => heading.current?.focus());
  }, []);

  if (load.kind === 'loading')
    return (
      <div className={styles.page} aria-busy="true">
        <p role="status" className={styles.help}>
          Loading your registration
        </p>
        <Skeleton variant="row" />
        <Skeleton variant="row" />
      </div>
    );
  if (load.kind === 'off')
    return (
      <div className={styles.page}>
        <h1 className="t-title-1">This part of Tatva isn&apos;t available yet.</h1>
        <p className={styles.help}>Everything else on Tatva works as usual.</p>
        <p>
          <Link href="/">Go home</Link>
        </p>
      </div>
    );
  if (load.kind === 'needs_role')
    return <AddProfessionalRole onAdded={() => setAttempt((a) => a + 1)} />;
  if (load.kind === 'signed_out')
    return (
      <div className={styles.page}>
        <h1 className="t-title-1">Work with Tatva as a professional</h1>
        <p className={styles.help}>
          Sign in with your mobile number to start. Your account stays the same.
        </p>
        <p>
          <Link href={signInHref(PRO_REGISTER_PATH)} className={styles.linkButton}>
            Sign in
          </Link>
        </p>
      </div>
    );
  if (load.kind === 'failed' || !lists)
    return (
      <div className={styles.page}>
        <Banner
          tone="danger"
          urgent
          title="We couldn't load your registration."
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setLoad({ kind: 'loading' });
                setAttempt((a) => a + 1);
              }}
            >
              Try again
            </Button>
          }
        />
      </div>
    );

  if (load.kind !== 'ready') return null;
  const meta = WEB_STEPS[step - 1]!;
  const apply = (state: RegistrationState) => setLoad({ kind: 'ready', state });
  const common = { state: load.state, lists, apply, go, step };
  return (
    <div className={styles.page}>
      <p className={styles.progress} aria-live="polite">
        {`Step ${step} of ${WEB_STEPS.length}: ${meta.label}`}
      </p>
      <div className={styles.bar} aria-hidden="true">
        <span style={{ width: `${(step / WEB_STEPS.length) * 100}%` }} />
      </div>
      <h1 className="t-title-1" tabIndex={-1} ref={heading} data-testid="step-heading">
        {HEADINGS[meta.id]}
      </h1>
      <p className={styles.help}>
        {load.state?.status === 'complete'
          ? 'Everything here is self-declared. If your profile is listed, people can see these details.'
          : 'Everything here is self-declared. Only you can see this draft.'}
      </p>
      {waiting.length > 0 ? (
        <Banner tone="info" icon="status-info" title={waitingText(waiting)} />
      ) : null}
      {meta.id === 'trade' && (
        <TradeStep key="t" {...common} details={details} onDetails={setDetails} />
      )}
      {meta.id === 'areas' && <AreasStep key="a" {...common} />}
      {meta.id === 'reach' && <ReachStep key="r" {...common} />}
      {meta.id === 'work' && <WorkStep key="w" {...common} />}
      {meta.id === 'styles' && <StylesStep key="s" {...common} />}
      {meta.id === 'rule' && <RuleStep state={load.state} go={go} />}
    </div>
  );
}

const HEADINGS = {
  trade: 'What is your trade?',
  areas: 'Where do you work?',
  reach: 'How far do you go?',
  work: 'What work do you take?',
  styles: 'Which styles do you work in?',
  rule: 'How listing works',
} as const;

type StepProps = {
  state: RegistrationState | null;
  lists: Lists;
  apply: (s: RegistrationState) => void;
  go: (n: number) => void;
  step: number;
};

/** The footer every saving step shares: Back, and "Save and continue" with its reason when held. */
function Footer({
  step,
  go,
  onSave,
  saving,
  reason,
  error,
}: {
  step: number;
  go: (n: number) => void;
  onSave: () => void;
  saving: boolean;
  reason: string | null;
  error: string | null;
}) {
  const online = useOnline();
  const why = !online ? 'You are offline. Save when you are back online.' : reason;
  return (
    <div className={styles.footer}>
      {error ? <Banner tone="danger" urgent title={error} /> : null}
      {why ? (
        <p className={styles.help} id="save-reason">
          {why}
        </p>
      ) : null}
      <div className={styles.actions}>
        {step > 1 ? (
          <Button variant="secondary" onClick={() => go(step - 1)} disabled={saving}>
            Back
          </Button>
        ) : null}
        <Button
          loading={saving}
          loadingLabel="Saving"
          disabled={!!why}
          aria-describedby={why ? 'save-reason' : undefined}
          onClick={onSave}
        >
          Save and continue
        </Button>
      </div>
    </div>
  );
}

function CheckList({
  legend,
  hint,
  type,
  name,
  options,
  isOn,
  isDisabled,
  onPick,
}: {
  legend: string;
  hint?: ReactNode;
  type: 'checkbox' | 'radio';
  name: string;
  options: { id: string; label: string }[];
  isOn: (id: string) => boolean;
  isDisabled?: (id: string) => boolean;
  onPick: (id: string) => void;
}) {
  return (
    <fieldset className={styles.group}>
      <legend className="t-title-3">{legend}</legend>
      {hint ? (
        <p className={styles.help} aria-live="polite">
          {hint}
        </p>
      ) : null}
      <ul className={styles.options}>
        {options.map((o) => (
          <li key={o.id}>
            <label className={styles.option}>
              <input
                type={type}
                name={name}
                checked={isOn(o.id)}
                disabled={isDisabled?.(o.id)}
                onChange={() => onPick(o.id)}
              />
              <span>{o.label}</span>
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}

function useSaver<T>(apply: (s: RegistrationState) => void, go: (n: number) => void, step: number) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(
    call: () => Promise<MemberResult<T>>,
    then: (data: T) => RegistrationState | null | Promise<RegistrationState | null>,
  ) {
    setSaving(true);
    setError(null);
    const r = await call();
    if (!r.ok) {
      setSaving(false);
      return setError(saveProblemText(r));
    }
    const next = await then(r.data);
    setSaving(false);
    if (next) apply(next);
    go(step + 1);
  }
  return { saving, error, run };
}

function TradeStep({
  state,
  lists,
  apply,
  go,
  step,
  details,
  onDetails,
}: StepProps & { details: ProDetails | null; onDetails: (d: ProDetails) => void }) {
  const [primary, setPrimary] = useState(state?.primary_category_id ?? '');
  const [extra, setExtra] = useState<string[]>(state?.additional_category_ids ?? []);
  const [query, setQuery] = useState('');
  const [firm, setFirm] = useState(!!details?.business_name);
  const [business, setBusiness] = useState(details?.business_name ?? '');
  const [gstin, setGstin] = useState(details?.gstin ?? '');
  const [coa, setCoa] = useState(details?.coa_registration_no ?? '');
  const [asked, setAsked] = useState(false);
  const fields = useRef<HTMLDivElement>(null);
  const { saving, error, run } = useSaver<unknown>(apply, go, step);
  const options = lists.categories.map((c) => ({ id: c.id, label: c.name }));
  // A chosen trade stays on the list whatever is typed, so nothing chosen is ever out of sight.
  const found = new Set(lists.categories.filter((c) => tradeMatches(c, query)).map((c) => c.id));
  const main = options.filter((o) => found.has(o.id) || o.id === primary);
  const others = options.filter(
    (o) => o.id !== primary && (found.has(o.id) || extra.includes(o.id)),
  );
  const needsCoa = lists.categories.some(
    (c) => c.requires_registration === 'coa' && (c.id === primary || extra.includes(c.id)),
  );
  const errors = asked ? detailErrors({ firm, business, gstin, coa, needsCoa }) : {};

  async function save(): Promise<MemberResult<unknown>> {
    const next: ProDetails = {
      business_name: business.trim() || null,
      gstin: gstin.trim().toUpperCase() || null,
      coa_registration_no: needsCoa
        ? coa.trim().toUpperCase()
        : (details?.coa_registration_no ?? null),
    };
    const changed = changedDetails(next, details);
    const trades = { primary_category_id: primary, additional_category_ids: extra };
    let r: MemberResult<unknown>;
    if (!state) {
      // The first save creates the professional record, with only what was filled in.
      const filled = Object.fromEntries(Object.entries(changed).filter(([, v]) => v !== null));
      r = await memberFetch('/professionals/me', null, {
        method: 'POST',
        body: { ...trades, ...filled },
      });
    } else {
      // The number goes first: the server checks an architect's trade against it.
      if (Object.keys(changed).length > 0) {
        r = await memberFetch('/professionals/me', null, { method: 'PATCH', body: changed });
        if (!r.ok) return r;
        onDetails(next);
      }
      r = await memberFetch('/professionals/me/categories', null, { method: 'POST', body: trades });
    }
    if (r.ok) onDetails(next);
    return r;
  }

  return (
    <>
      <Field
        label="Search trades"
        type="search"
        value={query}
        helper="In English or Hindi, for example tiles or बढ़ई."
        onChange={(e) => setQuery(e.target.value)}
      />
      {found.size === 0 ? (
        <p className={styles.help} role="status">
          No trade matches that search. Clear it to see them all.
        </p>
      ) : null}
      {main.length > 0 ? (
        <CheckList
          legend="Your main trade"
          type="radio"
          name="primary"
          options={main}
          isOn={(id) => primary === id}
          onPick={(id) => {
            setPrimary(id);
            setExtra(extra.filter((x) => x !== id));
          }}
        />
      ) : null}
      {others.length > 0 ? (
        <CheckList
          legend="Other trades you also do"
          hint={`Optional. Up to 3; ${extra.length} chosen.`}
          type="checkbox"
          name="extra"
          options={others}
          isOn={(id) => extra.includes(id)}
          isDisabled={(id) => !extra.includes(id) && extra.length >= 3}
          onPick={(id) => setExtra(toggled(extra, id, 3))}
        />
      ) : null}
      <CheckList
        legend="How you work"
        type="radio"
        name="firm"
        options={[
          { id: 'own', label: 'On my own' },
          { id: 'firm', label: 'A firm or studio' },
        ]}
        isOn={(id) => (id === 'firm') === firm}
        onPick={(id) => setFirm(id === 'firm')}
      />
      <div className={styles.group} ref={fields}>
        {needsCoa ? (
          <Field
            label={TRADE_COPY.coa}
            required
            autoComplete="off"
            maxLength={40}
            value={coa}
            helper={TRADE_COPY.coa_help}
            error={errors.coa_registration_no}
            onChange={(e) => setCoa(e.target.value)}
          />
        ) : null}
        <Field
          label={firm ? TRADE_COPY.business : TRADE_COPY.business_optional}
          required={firm}
          autoComplete="organization"
          maxLength={120}
          value={business}
          error={errors.business_name}
          onChange={(e) => setBusiness(e.target.value)}
        />
        <Field
          label={TRADE_COPY.gstin}
          autoComplete="off"
          autoCapitalize="characters"
          maxLength={15}
          value={gstin}
          helper={TRADE_COPY.gstin_help}
          error={errors.gstin}
          onChange={(e) => setGstin(e.target.value.toUpperCase())}
        />
      </div>
      <Footer
        step={step}
        go={go}
        saving={saving}
        error={error}
        reason={primary ? null : 'Choose your main trade.'}
        onSave={() => {
          setAsked(true);
          if (Object.keys(detailErrors({ firm, business, gstin, coa, needsCoa })).length > 0) {
            // To the first field that needs something, once its error is on the page.
            requestAnimationFrame(() =>
              fields.current?.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.focus(),
            );
            return;
          }
          void run(save, async () => {
            // Read the draft again so the later steps see what the server now holds.
            const r = await readRegistration();
            return r.kind === 'ready' ? r.state : null;
          });
        }}
      />
    </>
  );
}

function AreasStep({ state, lists, apply, go, step }: StepProps) {
  const [ids, setIds] = useState<string[]>(state?.locality_ids ?? []);
  const [query, setQuery] = useState('');
  const { saving, error, run } = useSaver<RegistrationState>(apply, go, step);
  const pins = state?.pincodes ?? [];
  const q = query.trim().toLowerCase();
  const shown = [...lists.localities]
    .sort((a, b) => a.name.localeCompare(b.name))
    .filter((l) => !q || l.name.toLowerCase().includes(q));
  const total = ids.length + pins.length;
  return (
    <>
      <Field
        label="Search localities"
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <CheckList
        legend="Localities"
        hint={`${total} of ${MAX_SERVICE_AREAS} areas chosen. You can add pincodes on the next step.`}
        type="checkbox"
        name="locality"
        options={shown.map((l) => ({ id: l.id, label: l.name }))}
        isOn={(id) => ids.includes(id)}
        isDisabled={(id) => !ids.includes(id) && total >= MAX_SERVICE_AREAS}
        onPick={(id) => setIds(toggled(ids, id))}
      />
      {shown.length === 0 ? <p className={styles.help}>No locality matches that search.</p> : null}
      <Footer
        step={step}
        go={go}
        saving={saving}
        error={error}
        reason={total === 0 ? 'No areas yet. Choose at least one locality.' : null}
        onSave={() =>
          void run(
            () =>
              memberFetch('/professionals/me/areas', RegistrationState, {
                method: 'PUT',
                body: {
                  locality_ids: ids,
                  pincodes: pins,
                  travel_limit_km: state?.travel_limit_km ?? null,
                  remote_ok: state?.remote_ok ?? false,
                },
              }),
            (s) => s,
          )
        }
      />
    </>
  );
}

function ReachStep({ state, apply, go, step }: StepProps) {
  const [pins, setPins] = useState<string[]>(state?.pincodes ?? []);
  const [draft, setDraft] = useState('');
  const [draftError, setDraftError] = useState<string | null>(null);
  const [travel, setTravel] = useState<TravelLimitKm | null>(state?.travel_limit_km ?? null);
  const [remote, setRemote] = useState(state?.remote_ok ?? false);
  const { saving, error, run } = useSaver<RegistrationState>(apply, go, step);
  const localities = state?.locality_ids.length ?? 0;
  const areas = localities + pins.length;

  function add() {
    const problem = pincodeProblem(draft, pins, localities);
    setDraftError(problem);
    if (problem) return;
    setPins([...pins, draft.trim()]);
    setDraft('');
  }
  return (
    <>
      <section className={styles.group} aria-labelledby="pin-h">
        <h2 id="pin-h" className="t-title-3">
          Pincodes
        </h2>
        <div className={styles.addRow}>
          <Field
            label="Add a pincode"
            inputMode="numeric"
            autoComplete="off"
            maxLength={6}
            value={draft}
            error={draftError}
            onChange={(e) => {
              setDraft(e.target.value.replace(/\D/g, ''));
              setDraftError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                add();
              }
            }}
          />
          <Button variant="secondary" disabled={draft.length === 0} onClick={add}>
            Add
          </Button>
        </div>
        {pins.length > 0 ? (
          <ul className={styles.chips} aria-label="Pincodes added">
            {pins.map((p) => (
              <li key={p}>
                <button
                  type="button"
                  className={styles.chip}
                  aria-label={`Remove pincode ${p}`}
                  onClick={() => setPins(pins.filter((x) => x !== p))}
                >
                  {p}
                  <span aria-hidden="true"> ×</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <p className={styles.help} aria-live="polite">
          {`${areas} of ${MAX_SERVICE_AREAS} areas (${localities} ${localities === 1 ? 'locality' : 'localities'}, ${pins.length} ${pins.length === 1 ? 'pincode' : 'pincodes'})`}
        </p>
      </section>
      <CheckList
        legend="Travel limit"
        hint="Optional. How far you travel from your areas for a site visit."
        type="radio"
        name="travel"
        options={[
          { id: 'none', label: 'No limit set' },
          ...TRAVEL_LIMITS.map((km) => ({ id: String(km), label: `Up to ${km} km` })),
        ]}
        isOn={(id) => (travel === null ? id === 'none' : id === String(travel))}
        onPick={(id) => setTravel(id === 'none' ? null : (Number(id) as TravelLimitKm))}
      />
      <label className={styles.option}>
        <input type="checkbox" checked={remote} onChange={() => setRemote(!remote)} />
        <span>I also consult remotely (video call)</span>
      </label>
      <Footer
        step={step}
        go={go}
        saving={saving}
        error={error}
        reason={
          areas === 0
            ? 'No areas yet. Add at least one pincode, or go back and choose a locality.'
            : null
        }
        onSave={() =>
          void run(
            () =>
              memberFetch('/professionals/me/areas', RegistrationState, {
                method: 'PUT',
                body: {
                  locality_ids: state?.locality_ids ?? [],
                  pincodes: pins,
                  travel_limit_km: travel,
                  remote_ok: remote,
                },
              }),
            (s) => s,
          )
        }
      />
    </>
  );
}

function WorkStep({ state, apply, go, step }: StepProps) {
  const [bands, setBands] = useState<ProBudgetBand[]>(state?.budget_bands ?? []);
  const [langs, setLangs] = useState<WorkLanguage[]>(state?.languages ?? []);
  const { saving, error, run } = useSaver<RegistrationState>(apply, go, step);
  return (
    <>
      <CheckList
        legend="Project budgets you take"
        hint="Choose one or more."
        type="checkbox"
        name="band"
        options={BUDGET_BANDS}
        isOn={(id) => bands.includes(id as ProBudgetBand)}
        onPick={(id) => setBands(toggled(bands, id as ProBudgetBand))}
      />
      <CheckList
        legend="Languages you work in"
        hint="Choose one or more."
        type="checkbox"
        name="language"
        options={LANGUAGES}
        isOn={(id) => langs.includes(id as WorkLanguage)}
        onPick={(id) => setLangs(toggled(langs, id as WorkLanguage))}
      />
      <Footer
        step={step}
        go={go}
        saving={saving}
        error={error}
        reason={
          bands.length === 0
            ? 'Choose at least one budget.'
            : langs.length === 0
              ? 'Choose at least one language.'
              : null
        }
        onSave={() =>
          void run(
            () =>
              memberFetch('/professionals/me/preferences', RegistrationState, {
                method: 'PUT',
                body: { budget_bands: bands, languages: langs, style_ids: state?.style_ids ?? [] },
              }),
            (s) => s,
          )
        }
      />
    </>
  );
}

function StylesStep({ state, lists, apply, go, step }: StepProps) {
  const [ids, setIds] = useState<string[]>(state?.style_ids ?? []);
  const { saving, error, run } = useSaver<RegistrationState>(apply, go, step);
  return (
    <>
      {lists.styles.length === 0 ? (
        <p className={styles.help}>There are no styles to choose from yet. You can go on.</p>
      ) : (
        <CheckList
          legend="Styles you work in"
          hint={`Optional. Up to ${MAX_STYLE_TAGS}; ${ids.length} chosen.`}
          type="checkbox"
          name="style"
          options={lists.styles.map((s) => ({ id: s.id, label: s.name }))}
          isOn={(id) => ids.includes(id)}
          isDisabled={(id) => !ids.includes(id) && ids.length >= MAX_STYLE_TAGS}
          onPick={(id) => setIds(toggled(ids, id, MAX_STYLE_TAGS))}
        />
      )}
      <Footer
        step={step}
        go={go}
        saving={saving}
        error={error}
        reason={null}
        onSave={() =>
          void run(
            () =>
              memberFetch('/professionals/me/preferences', RegistrationState, {
                method: 'PUT',
                body: {
                  budget_bands: state?.budget_bands ?? [],
                  languages: state?.languages ?? [],
                  style_ids: ids,
                },
              }),
            (s) => s,
          )
        }
      />
    </>
  );
}

const MISSING_WORD: Record<string, string> = {
  primary_category: 'your main trade',
  service_area: 'a service area',
  budget_bands: 'a project budget',
  languages: 'a working language',
};

function RuleStep({ state, go }: { state: RegistrationState | null; go: (n: number) => void }) {
  const missing = state?.missing ?? [];
  return (
    <section className={styles.group} aria-labelledby="rule-h">
      <h2 id="rule-h" className="t-title-3">
        Tatva lists only verified professionals with a complete profile.
      </h2>
      <p>No one pays to appear higher.</p>
      <p data-testid="draft-status">
        {state?.status === 'complete'
          ? 'Your registration details are complete. Tatva checks every profile before it is listed.'
          : 'Your registration is a draft. Only you can see it.'}
      </p>
      {missing.length > 0 ? (
        <p
          className={styles.help}
        >{`Still needed: ${missing.map((m) => MISSING_WORD[m] ?? m).join(', ')}.`}</p>
      ) : null}
      <div className={styles.actions}>
        <Button variant="secondary" onClick={() => go(5)}>
          Back
        </Button>
        <Link href="/" className={styles.linkButton}>
          Done for now
        </Link>
      </div>
    </section>
  );
}

/**
 * A signed-in member whose account has no professional side yet (the welcome step was skipped, or
 * they came straight here). One button adds it, then registration starts at step 1. The server
 * needs a name on the account first, so the name field appears when it is missing.
 */
function AddProfessionalRole({ onAdded }: { onAdded: () => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [needName, setNeedName] = useState(false);
  const [name, setName] = useState('');
  const add = async () => {
    if (needName) {
      const clean = name.trim().replace(/\s+/g, ' ');
      if (!PersonName.safeParse(clean).success)
        return setProblem('Enter your name as you would like homeowners to see it.');
      if (!(await saveAccountName(clean)))
        return setProblem("We couldn't save your name. Check your connection and try again.");
    }
    const outcome = await addProfessionalRole();
    if (outcome === 'added') return onAdded();
    if (outcome === 'name_required') {
      setNeedName(true);
      return setProblem('Add your name first. Homeowners see it on your profile.');
    }
    setProblem("We couldn't add it. Check your connection and try again.");
  };
  return (
    <div className={styles.page}>
      <h1 className="t-title-1">Work with Tatva as a professional</h1>
      <p className={styles.help}>
        Your account is set up as a homeowner. Add the professional side to register your work. You
        keep the same account and can switch between the two any time.
      </p>
      {needName ? (
        <Field
          label="Your name"
          autoComplete="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      ) : null}
      {problem ? (
        <p role="alert" className={styles.help}>
          {problem}
        </p>
      ) : null}
      <p>
        <Button
          loading={busy}
          onClick={() => {
            setBusy(true);
            setProblem(null);
            void add().finally(() => setBusy(false));
          }}
        >
          Add professional to my account
        </Button>
      </p>
    </div>
  );
}
