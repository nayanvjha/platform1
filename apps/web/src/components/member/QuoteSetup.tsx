'use client';

import {
  FIRM_WORDS as F,
  GST_STATE_CHOICES,
  lineTaxFrom,
  lineTaxValue,
  LINE_TAX_CHOICES,
  paiseAsText,
  paiseFromText,
  PRICING_METHOD_TEXT,
  QUOTATION_UNIT_LABEL,
  QUOTE_BUILDER_WORDS as B,
  QuoteProfilePut,
  stateCodeFromGstin,
  type Firm,
  type PricingMethod,
  type QuotationUnit,
  type RateItem,
  type RateLibrary,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { ErrorPanel } from '@tatva/ui-web/states/ErrorPanel';
import { Field, SelectField, TextAreaField } from '@tatva/ui-web/ui/Field';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import type { MemberResult } from '@/lib/member-api';
import { FIRM_PATHS, firmClient } from './firm/firm-client';
import { quoteClient } from './quote-client';
import styles from './quote.module.css';
import { FinishRegistration } from './FinishRegistration';
import spine from './spine.module.css';

const FAILED = 'That could not be saved. Try again.';
const BLOCKED = 'Remove phone numbers and links from the names and descriptions.';
const said = (r: Extract<MemberResult<unknown>, { ok: false }>) =>
  r.code === 'BLOCKED_TEXT' ? BLOCKED : FAILED;

const EMPTY: QuoteProfilePut = {
  business_name: '',
  address: '',
  state_code: null,
  gstin: null,
  phone: null,
  email: null,
  logo_file_id: null,
  number_prefix: 'QT',
  default_terms: '',
  payment_instructions: '',
};

/** A firm's details in the shape of the form; the form never loads for a role that may not see them. */
const firmProfile = (f: Firm): QuoteProfilePut | 'failed' =>
  f.details ? { ...f.details, logo_file_id: null } : 'failed';

/** INT-05 FR-1, and a firm's own: the business details printed on every quote. */
export function QuoteDetails({ firmId }: { firmId?: string }) {
  const [p, setP] = useState<QuoteProfilePut | null | 'failed'>(null);
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null);
  const [wrong, setWrong] = useState<Record<string, string>>({});
  const [logo, setLogo] = useState<string | null>(null);
  useEffect(() => {
    // A firm's quote prints no logo: the only one Tatva holds is on a person's own profile.
    if (firmId) return;
    let live = true;
    void quoteClient.extras().then((r) => live && r.ok && setLogo(r.data.logo?.file_id ?? null));
    return () => {
      live = false;
    };
  }, [firmId]);
  useEffect(() => {
    let live = true;
    const read = firmId
      ? firmClient.get(firmId).then((r) => (r.ok ? firmProfile(r.data) : 'failed'))
      : quoteClient.profile().then((r) => (r.ok ? (r.data.profile ?? EMPTY) : 'failed'));
    void read.then((next) => live && setP(next));
    return () => {
      live = false;
    };
  }, [firmId, tick]);
  if (p === null)
    return (
      <p role="status" className={styles.muted}>
        Loading
      </p>
    );
  if (p === 'failed')
    return (
      <FinishRegistration>
        <ErrorPanel
          onRetry={() => {
            setP(null);
            setTick((n) => n + 1);
          }}
        />
      </FinishRegistration>
    );
  const set = (k: keyof QuoteProfilePut, v: string, orNull = false) => {
    setP({ ...p, [k]: orNull && !v.trim() ? null : v });
    setNote(null);
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const body = {
      ...p,
      gstin: p.gstin?.trim().toUpperCase() || null,
      number_prefix: p.number_prefix.trim().toUpperCase(),
    };
    // The first two digits of a GSTIN are its state, so the two can never disagree.
    const parsed = QuoteProfilePut.safeParse({
      ...body,
      state_code: stateCodeFromGstin(body.gstin) ?? body.state_code,
    });
    if (!parsed.success) {
      const words: Record<string, string> = {
        business_name: 'Enter the business name.',
        gstin: 'Check the GSTIN: 15 letters and numbers.',
        phone: 'Check the phone number.',
        email: 'Check the email address.',
        number_prefix: 'Use 1 to 10 letters, numbers or hyphens.',
      };
      setWrong(
        Object.fromEntries(
          parsed.error.issues.map((i) => {
            const k = String(i.path[0]);
            return [k, words[k] ?? 'Check this.'];
          }),
        ),
      );
      setNote({ text: 'Some details need another look.', bad: true });
      return;
    }
    setWrong({});
    setBusy(true);
    if (firmId) {
      const { logo_file_id: _none, ...details } = parsed.data;
      const r = await firmClient.putDetails(firmId, details);
      setBusy(false);
      if (r.ok) setP(firmProfile(r.data));
      return setNote(r.ok ? { text: B.saved, bad: false } : { text: said(r), bad: true });
    }
    const r = await quoteClient.saveProfile(parsed.data);
    setBusy(false);
    if (r.ok) setP(r.data.profile ?? EMPTY);
    setNote(r.ok ? { text: B.saved, bad: false } : { text: said(r), bad: true });
  };
  const area = (
    k: 'address' | 'default_terms' | 'payment_instructions',
    label: string,
    max: number,
  ) => (
    <TextAreaField
      label={label}
      rows={3}
      maxLength={max}
      value={p[k]}
      error={wrong[k]}
      onChange={(e) => set(k, e.target.value)}
    />
  );
  const gstState = stateCodeFromGstin(p.gstin?.trim().toUpperCase());
  return (
    <article className={spine.page} aria-labelledby="details-title">
      {firmId ? (
        <Link href={FIRM_PATHS.firm(firmId)}>{F.title}</Link>
      ) : (
        <Link href="/pro/quotes">{B.list}</Link>
      )}
      <h1 id="details-title" className="t-title-1">
        {B.details}
      </h1>
      <p className={styles.muted}>{firmId ? F.detailsHelp : B.detailsHelp}</p>
      <form className={styles.stack} noValidate onSubmit={(e) => void save(e)}>
        <Field
          label="Business name"
          value={p.business_name}
          maxLength={120}
          required
          error={wrong.business_name}
          onChange={(e) => set('business_name', e.target.value)}
        />
        {area('address', 'Address', 400)}
        <Field
          label="GSTIN (leave empty if you are not registered)"
          value={p.gstin ?? ''}
          maxLength={15}
          autoCapitalize="characters"
          error={wrong.gstin}
          onChange={(e) => set('gstin', e.target.value, true)}
        />
        <SelectField
          label="State"
          value={gstState ?? p.state_code ?? ''}
          disabled={gstState !== null}
          helper={gstState ? 'Taken from your GSTIN.' : undefined}
          error={wrong.state_code}
          onChange={(e) => set('state_code', e.target.value, true)}
        >
          <option value="">Choose the state</option>
          {GST_STATE_CHOICES.map(({ value: code, label: name }) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </SelectField>
        <Field
          label="Business phone (printed on the quote)"
          type="tel"
          value={p.phone ?? ''}
          maxLength={20}
          error={wrong.phone}
          onChange={(e) => set('phone', e.target.value, true)}
        />
        <Field
          label="Business email (printed on the quote)"
          type="email"
          value={p.email ?? ''}
          maxLength={200}
          error={wrong.email}
          onChange={(e) => set('email', e.target.value, true)}
        />
        <Field
          label="Quote number starts with"
          value={p.number_prefix}
          maxLength={10}
          helper="For example QT gives QT/2026-27/0001."
          error={wrong.number_prefix}
          onChange={(e) => set('number_prefix', e.target.value)}
        />
        {logo || p.logo_file_id ? (
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={p.logo_file_id !== null}
              onChange={(e) => {
                setP({ ...p, logo_file_id: e.target.checked ? (logo ?? p.logo_file_id) : null });
                setNote(null);
              }}
            />
            {B.logo}
          </label>
        ) : null}
        {area('default_terms', 'Terms printed on each quote', 4000)}
        {area('payment_instructions', 'How your client pays you, outside Tatva', 1000)}
        <div className={styles.actions}>
          <button type="submit" className={buttonClass('primary')} disabled={busy}>
            {busy ? B.saving : 'Save'}
          </button>
        </div>
        {note ? <p role={note.bad ? 'alert' : 'status'}>{note.text}</p> : null}
      </form>
    </article>
  );
}

interface ItemForm {
  id: string | null;
  room_id: string;
  name: string;
  description: string;
  pricing_method: PricingMethod;
  unit: QuotationUnit;
  rate: string;
  tax: string;
}
const blankItem = (room_id: string): ItemForm => ({
  id: null,
  room_id,
  name: '',
  description: '',
  pricing_method: 'unit',
  unit: 'nos',
  rate: '',
  tax: '',
});
const itemForm = (room_id: string, i: RateItem): ItemForm => ({
  id: i.id,
  room_id,
  name: i.name,
  description: i.description,
  pricing_method: i.pricing_method,
  unit: i.unit,
  rate: paiseAsText(i.rate_paise),
  tax: lineTaxValue(i),
});
const unitsFor = (m: PricingMethod): QuotationUnit[] =>
  m === 'area'
    ? ['sq_ft', 'sq_m']
    : m === 'lump_sum'
      ? ['lot']
      : (Object.keys(QUOTATION_UNIT_LABEL) as QuotationUnit[]);

/** INT-05 FR-2: the professional's own project types, rooms and items. */
export function RateLibraryPage() {
  const [lib, setLib] = useState<RateLibrary | null | 'failed'>(null);
  const [tick, setTick] = useState(0);
  const [typeId, setTypeId] = useState<string | null>(null);
  const [form, setForm] = useState<ItemForm | null>(null);
  const [adding, setAdding] = useState<{ kind: 'types' | 'rooms'; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void quoteClient.rates().then((r) => live && setLib(r.ok ? r.data : 'failed'));
    return () => {
      live = false;
    };
  }, [tick]);
  if (lib === null)
    return (
      <p role="status" className={styles.muted}>
        Loading
      </p>
    );
  if (lib === 'failed')
    return (
      <FinishRegistration>
        <ErrorPanel
          onRetry={() => {
            setLib(null);
            setTick((n) => n + 1);
          }}
        />
      </FinishRegistration>
    );
  const types = lib.project_types.filter((t) => !t.archived);
  const type = types.find((t) => t.id === typeId) ?? types[0] ?? null;
  const write = async (work: Promise<MemberResult<unknown>>, after: () => void) => {
    setBusy(true);
    setError(null);
    const r = await work;
    setBusy(false);
    if (!r.ok) return setError(r.status === 409 ? 'That name is already used here.' : said(r));
    after();
    setTick((n) => n + 1);
  };
  const saveItem = (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const rate = paiseFromText(form.rate);
    if (!form.name.trim()) return setError('Enter the item name.');
    if (rate === null) return setError('Enter the rate in rupees, for example 1250.');
    const body = {
      category: '',
      name: form.name.trim(),
      description: form.description.trim(),
      pricing_method: form.pricing_method,
      unit: form.unit,
      rate_paise: rate,
      ...lineTaxFrom(form.tax),
    };
    void write(
      form.id
        ? quoteClient.changeRate('items', form.id, {
            name: body.name,
            description: body.description,
            pricing_method: body.pricing_method,
            unit: body.unit,
            rate_paise: body.rate_paise,
            ...lineTaxFrom(form.tax),
          })
        : quoteClient.addRate('items', {
            ...body,
            room_id: form.room_id,
            material_spec: '',
            labour_spec: '',
            sort_order: 0,
          }),
      () => setForm(null),
    );
  };
  const name = (kind: 'types' | 'rooms', label: string) =>
    adding?.kind === kind ? (
      <form
        className={styles.actions}
        onSubmit={(e) => {
          e.preventDefault();
          if (!adding.name.trim()) return;
          void write(
            quoteClient.addRate(kind, {
              name: adding.name.trim(),
              ...(kind === 'rooms' ? { project_type_id: type!.id } : {}),
            }),
            () => setAdding(null),
          );
        }}
      >
        <label className={styles.field}>
          {label}
          <input
            value={adding.name}
            maxLength={60}
            onChange={(e) => setAdding({ kind, name: e.target.value })}
          />
        </label>
        <button type="submit" className={buttonClass('secondary')} disabled={busy}>
          Add
        </button>
      </form>
    ) : (
      <button
        type="button"
        className={buttonClass('tertiary')}
        onClick={() => setAdding({ kind, name: '' })}
      >
        {label}
      </button>
    );
  return (
    <article className={spine.page} aria-labelledby="rates-title">
      <Link href="/pro/quotes">{B.list}</Link>
      <h1 id="rates-title" className="t-title-1">
        {B.rates}
      </h1>
      <p className={styles.muted}>{B.ratesHelp}</p>
      <div className={styles.actions}>
        <label className={styles.field}>
          Project type
          <select value={type?.id ?? ''} onChange={(e) => setTypeId(e.target.value)}>
            {types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        {name('types', 'Add a project type')}
      </div>
      {error ? <p role="alert">{error}</p> : null}
      {type?.rooms
        .filter((r) => !r.archived)
        .map((room) => (
          <section key={room.id} className={styles.tight} aria-label={room.name}>
            <div className={styles.row}>
              <h2 className="t-title-3">{room.name}</h2>
              <button
                type="button"
                className={buttonClass('tertiary')}
                aria-label={`Archive ${room.name}`}
                disabled={busy}
                onClick={() =>
                  void write(quoteClient.changeRate('rooms', room.id, { archived: true }), () => {})
                }
              >
                Archive
              </button>
            </div>
            <ul className={styles.rows}>
              {room.items
                .filter((i) => !i.archived)
                .map((i) => (
                  <li key={i.id} className={styles.row}>
                    <span>
                      {i.name}
                      <span className={styles.small}>
                        {' '}
                        {i.rate.display} per {QUOTATION_UNIT_LABEL[i.unit]}
                      </span>
                    </span>
                    <span className={styles.actions}>
                      <button
                        type="button"
                        className={buttonClass('tertiary')}
                        aria-label={`Edit ${i.name}`}
                        onClick={() => setForm(itemForm(room.id, i))}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className={buttonClass('tertiary')}
                        aria-label={`Archive ${i.name}`}
                        disabled={busy}
                        onClick={() =>
                          void write(
                            quoteClient.changeRate('items', i.id, { archived: true }),
                            () => {},
                          )
                        }
                      >
                        Archive
                      </button>
                    </span>
                  </li>
                ))}
            </ul>
            {form?.room_id === room.id ? (
              <form className={styles.summary} onSubmit={saveItem}>
                <label className={styles.field}>
                  Item
                  <input
                    value={form.name}
                    maxLength={120}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </label>
                <label className={styles.field}>
                  Description
                  <input
                    value={form.description}
                    maxLength={500}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                  />
                </label>
                <label className={styles.field}>
                  How it is priced
                  <select
                    value={form.pricing_method}
                    onChange={(e) => {
                      const m = e.target.value as PricingMethod;
                      const units = unitsFor(m);
                      setForm({
                        ...form,
                        pricing_method: m,
                        unit: units.includes(form.unit) ? form.unit : units[0]!,
                      });
                    }}
                  >
                    {Object.entries(PRICING_METHOD_TEXT).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={styles.field}>
                  Unit
                  <select
                    value={form.unit}
                    onChange={(e) => setForm({ ...form, unit: e.target.value as QuotationUnit })}
                  >
                    {unitsFor(form.pricing_method).map((u) => (
                      <option key={u} value={u}>
                        {QUOTATION_UNIT_LABEL[u]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={styles.field}>
                  Rate in rupees
                  <input
                    inputMode="decimal"
                    value={form.rate}
                    onChange={(e) => setForm({ ...form, rate: e.target.value })}
                  />
                </label>
                <label className={styles.field}>
                  GST
                  <select
                    value={form.tax}
                    onChange={(e) => setForm({ ...form, tax: e.target.value })}
                  >
                    {LINE_TAX_CHOICES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>
                <div className={styles.actions}>
                  <button type="submit" className={buttonClass('primary')} disabled={busy}>
                    Save the item
                  </button>
                  <button
                    type="button"
                    className={buttonClass('tertiary')}
                    onClick={() => setForm(null)}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                className={buttonClass('tertiary')}
                aria-label={`Add an item to ${room.name}`}
                onClick={() => setForm(blankItem(room.id))}
              >
                Add an item
              </button>
            )}
          </section>
        ))}
      {type ? name('rooms', 'Add a room') : null}
    </article>
  );
}
