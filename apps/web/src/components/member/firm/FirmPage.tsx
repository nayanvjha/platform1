'use client';

import {
  firmRoleCan,
  FIRM_ROLE_MANAGES,
  FIRM_WORDS as F,
  QUOTE_BUILDER_WORDS as B,
  type Firm,
  type FirmClient,
  type FirmClientPut,
  type FirmMember,
  type FirmNeed,
  type FirmRole,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { Dialog } from '@tatva/ui-web/ui/Dialog';
import { Field, SelectField, TextAreaField } from '@tatva/ui-web/ui/Field';
import { Tabs, tabId, tabPanelId } from '@tatva/ui-web/ui/Tabs';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useState, type FormEvent } from 'react';
import { dayText } from '@/lib/job-estimate';
import type { MemberResult } from '@/lib/member-api';
import styles from '../quote.module.css';
import spine from '../spine.module.css';
import { FIRM_PATHS, firmClient, firmProblem } from './firm-client';
import { FirmTodayTab } from './FirmTodayTab';
import { useFirmRead } from './use-firm-read';

type Tab = 'today' | 'jobs' | 'clients' | 'people';

/** One firm: its outside jobs, its private clients and its people. */
export function FirmPage({
  firmId,
  rates,
  cost,
  privacy,
  today,
}: {
  firmId: string;
  rates?: true | undefined;
  cost?: true | undefined;
  privacy?: true | undefined;
  /** The page opens on what waits on this person. */
  today?: true | undefined;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>(today ? 'today' : 'jobs');
  const { data: firm, wait } = useFirmRead(useCallback(() => firmClient.get(firmId), [firmId]));
  const { data: mine } = useFirmRead(firmClient.list);
  if (!firm) return wait;
  const can = (n: FirmNeed) => firmRoleCan(firm.role, n);
  return (
    <article className={spine.page} aria-labelledby="firm-title">
      <div className={spine.head}>
        <h1 id="firm-title" className="t-title-1">
          {firm.name}
        </h1>
        <div className={styles.actions}>
          {mine && mine.firms.length > 1 ? (
            <SelectField
              label="Firm"
              value={firmId}
              onChange={(e) => router.push(FIRM_PATHS.firm(e.target.value))}
            >
              {mine.firms.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </SelectField>
          ) : null}
          {cost && can('price.read') ? (
            <Link href={FIRM_PATHS.designs(firmId)} className={buttonClass('secondary')}>
              Designs and their cost
            </Link>
          ) : null}
          {rates && can('price.write') ? (
            <Link href={FIRM_PATHS.rates(firmId)} className={buttonClass('secondary')}>
              Your rates
            </Link>
          ) : null}
          {privacy && can('firm.data') ? (
            <Link href={FIRM_PATHS.privacy(firmId)} className={buttonClass('secondary')}>
              Data and privacy
            </Link>
          ) : null}
          {can('firm.edit') ? (
            <Link href={FIRM_PATHS.details(firmId)} className={buttonClass('secondary')}>
              {B.details}
            </Link>
          ) : null}
        </div>
      </div>
      <p className={styles.muted}>
        Your role: {F.roles[firm.role]}. {F.roleHelp[firm.role]}.
      </p>
      {mine && mine.invites.length > 0 ? (
        <p>
          <Link href={FIRM_PATHS.home}>Another firm asks you to join</Link>
        </p>
      ) : null}
      <Tabs<Tab>
        label="Parts of the firm"
        idPrefix="firm"
        value={tab}
        onChange={setTab}
        tabs={[
          ...(today ? [{ key: 'today' as const, label: 'Today' }] : []),
          { key: 'jobs', label: 'Jobs' },
          { key: 'clients', label: 'Clients' },
          { key: 'people', label: 'People' },
        ]}
      />
      <div
        role="tabpanel"
        id={tabPanelId('firm', tab)}
        aria-labelledby={tabId('firm', tab)}
        className={styles.stack}
      >
        {tab === 'today' ? (
          <FirmTodayTab
            firm={firm}
            onJobs={() => setTab('jobs')}
            onClients={() => setTab('clients')}
          />
        ) : tab === 'jobs' ? (
          <Jobs firm={firm} onClients={() => setTab('clients')} />
        ) : tab === 'clients' ? (
          <Clients firm={firm} />
        ) : (
          <People firm={firm} />
        )}
      </div>
    </article>
  );
}

/** One write at a time, with what went wrong. */
function useWrite(done: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const write = async (work: () => Promise<MemberResult<unknown>>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    const r = await work();
    setBusy(false);
    if (r.ok) done();
    else setError(firmProblem(r));
    return r.ok;
  };
  return { busy, error, setError, write };
}

function Jobs({ firm, onClients }: { firm: Firm; onClients: () => void }) {
  const router = useRouter();
  const { data: jobs, wait } = useFirmRead(useCallback(() => firmClient.jobs(firm.id), [firm.id]));
  const { data: clients } = useFirmRead(useCallback(() => firmClient.clients(firm.id), [firm.id]));
  const [title, setTitle] = useState('');
  const [client, setClient] = useState('');
  const { busy, error, setError, write } = useWrite(() => {});
  if (!jobs) return wait;
  const open = (clients?.data ?? []).filter((c) => !c.removed);
  const add = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !client) return setError('Name the job and choose the client.');
    void write(async () => {
      const r = await firmClient.createJob(firm.id, title.trim(), client);
      if (r.ok) router.push(FIRM_PATHS.job(firm.id, r.data.id));
      return r;
    });
  };
  return (
    <>
      {jobs.data.length === 0 ? <p className={styles.muted}>No jobs yet.</p> : null}
      <ul className={styles.rows} data-testid="firm-jobs">
        {jobs.data.map((j) => (
          <li key={j.id} className={styles.row}>
            <span className={styles.tight}>
              <Link href={FIRM_PATHS.job(firm.id, j.id)} className={styles.source}>
                {j.title}
              </Link>
              <span className={styles.marks}>
                <span className={styles.evidence}>{F.outside}</span>
                <span className={styles.small}>{j.client.name}</span>
              </span>
            </span>
            <span className={styles.small}>
              {F.status[j.status]}, {dayText(j.updated_at)}
            </span>
          </li>
        ))}
      </ul>
      {!firmRoleCan(firm.role, 'job.write') || !clients ? null : open.length === 0 ? (
        <section className={styles.summary} aria-labelledby="new-job">
          <h2 id="new-job" className="t-title-2">
            Start a job
          </h2>
          <p>A job belongs to a client, so add the client first.</p>
          <div>
            <button type="button" className={buttonClass('primary')} onClick={onClients}>
              Go to clients
            </button>
          </div>
        </section>
      ) : (
        <form className={styles.summary} aria-labelledby="new-job" noValidate onSubmit={add}>
          <h2 id="new-job" className="t-title-2">
            Start a job for an outside client
          </h2>
          <p className={styles.muted}>{F.nothingSent}</p>
          <div className={styles.cells}>
            <Field
              label="Job"
              placeholder="Bedroom wardrobe"
              value={title}
              maxLength={80}
              onChange={(e) => setTitle(e.target.value)}
            />
            <SelectField label="Client" value={client} onChange={(e) => setClient(e.target.value)}>
              <option value="">Choose a client</option>
              {open.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </SelectField>
          </div>
          {error ? <p role="alert">{error}</p> : null}
          <div>
            <button type="submit" className={buttonClass('primary')} disabled={busy}>
              Start the job
            </button>
          </div>
        </form>
      )}
    </>
  );
}

interface ClientForm {
  id: string | null;
  name: string;
  kind: '' | 'phone' | 'email';
  value: string;
  note: string;
}
const NO_CLIENT: ClientForm = { id: null, name: '', kind: '', value: '', note: '' };

function Clients({ firm }: { firm: Firm }) {
  const { data, again, wait } = useFirmRead(
    useCallback(() => firmClient.clients(firm.id), [firm.id]),
  );
  const [form, setForm] = useState<ClientForm | null>(null);
  const [leaving, setLeaving] = useState<FirmClient | null>(null);
  const { busy, error, setError, write } = useWrite(() => {
    setForm(null);
    setLeaving(null);
    again();
  });
  if (!data) return wait;
  const edits = firmRoleCan(firm.role, 'client.write');
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    if (!form.name.trim()) return setError('Enter the client’s name.');
    if (form.kind && !form.value.trim())
      return setError(`Enter the ${form.kind}, or choose "Not saved".`);
    const body: FirmClientPut = {
      name: form.name.trim(),
      contact: form.kind ? { kind: form.kind, value: form.value.trim() } : null,
      note: form.note.trim(),
    };
    void write(() =>
      form.id ? firmClient.putClient(firm.id, form.id, body) : firmClient.addClient(firm.id, body),
    );
  };
  return (
    <>
      <p className={styles.muted}>{F.clientPrivate}</p>
      {data.data.length === 0 ? <p className={styles.muted}>No clients yet.</p> : null}
      <ul className={styles.rows} data-testid="firm-clients">
        {data.data.map((c) => (
          <li key={c.id} className={styles.row}>
            <span className={styles.tight}>
              <span>{c.name}</span>
              <span className={styles.small}>
                {[c.contact?.value, c.note, c.jobs === 1 ? '1 job' : `${c.jobs} jobs`]
                  .filter(Boolean)
                  .join('. ')}
              </span>
            </span>
            {edits && !c.removed ? (
              <span className={styles.actions}>
                <button
                  type="button"
                  className={buttonClass('tertiary')}
                  aria-label={`Change ${c.name}`}
                  onClick={() => {
                    setError(null);
                    setForm({
                      id: c.id,
                      name: c.name,
                      kind: c.contact?.kind ?? '',
                      value: c.contact?.value ?? '',
                      note: c.note ?? '',
                    });
                  }}
                >
                  Change
                </button>
                <button
                  type="button"
                  className={buttonClass('tertiary')}
                  aria-label={`Remove ${c.name}`}
                  onClick={() => setLeaving(c)}
                >
                  Remove
                </button>
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      {!edits ? null : form ? (
        <form className={styles.summary} aria-labelledby="client-form" noValidate onSubmit={save}>
          <h2 id="client-form" className="t-title-2">
            {form.id ? 'Change this client' : 'Add a client'}
          </h2>
          <div className={styles.cells}>
            <Field
              label="Name"
              value={form.name}
              maxLength={80}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
            <SelectField
              label="How you reach them"
              value={form.kind}
              onChange={(e) =>
                setForm({ ...form, kind: e.target.value as ClientForm['kind'], value: '' })
              }
            >
              <option value="">Not saved</option>
              <option value="phone">Phone</option>
              <option value="email">Email</option>
            </SelectField>
            {form.kind ? (
              <Field
                label={form.kind === 'phone' ? 'Phone' : 'Email'}
                type={form.kind === 'phone' ? 'tel' : 'email'}
                value={form.value}
                maxLength={200}
                onChange={(e) => setForm({ ...form, value: e.target.value })}
              />
            ) : null}
          </div>
          <TextAreaField
            label="Private note"
            rows={2}
            maxLength={500}
            value={form.note}
            onChange={(e) => setForm({ ...form, note: e.target.value })}
          />
          {error ? <p role="alert">{error}</p> : null}
          <div className={styles.actions}>
            <button type="submit" className={buttonClass('primary')} disabled={busy}>
              Save
            </button>
            <button
              type="button"
              className={buttonClass('secondary')}
              onClick={() => {
                setError(null);
                setForm(null);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div>
          <button
            type="button"
            className={buttonClass('primary')}
            onClick={() => {
              setError(null);
              setForm(NO_CLIENT);
            }}
          >
            Add a client
          </button>
        </div>
      )}
      <Dialog
        open={leaving !== null}
        destructive
        title={`Remove ${leaving?.name ?? 'this client'}?`}
        body="Their name, contact and note are erased for good. Their jobs and quotes stay, without the name."
        confirmLabel="Remove"
        confirmLoadingLabel="Removing"
        submitting={busy}
        error={leaving ? error : null}
        onClose={() => {
          setError(null);
          setLeaving(null);
        }}
        onConfirm={() => leaving && void write(() => firmClient.removeClient(firm.id, leaving.id))}
      />
    </>
  );
}

function People({ firm }: { firm: Firm }) {
  const router = useRouter();
  const { data, again, wait } = useFirmRead(
    useCallback(() => firmClient.members(firm.id), [firm.id]),
  );
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<FirmRole>('designer');
  const [ending, setEnding] = useState<FirmMember | null>(null);
  const [invited, setInvited] = useState(false);
  const { busy, error, setError, write } = useWrite(again);
  if (!data) return wait;
  const gives = FIRM_ROLE_MANAGES[firm.role];
  const nameOf = (m: FirmMember) =>
    m.name ?? (m.phone_last4 ? `Number ending ${m.phone_last4}` : 'Invited person');
  const invite = async (e: FormEvent) => {
    e.preventDefault();
    setInvited(false);
    if (!phone.trim()) return setError('Enter their mobile number.');
    if (await write(() => firmClient.invite(firm.id, phone.trim(), role))) {
      setPhone('');
      setInvited(true);
    }
  };
  return (
    <>
      <ul className={styles.rows} data-testid="firm-people">
        {data.data.map((m) => (
          <li key={m.id} className={styles.row}>
            <span className={styles.tight}>
              <span>
                {nameOf(m)}
                {m.is_you ? ' (you)' : ''}
              </span>
              <span className={styles.small}>
                {F.roles[m.role]}
                {m.status === 'invited' ? ', has not joined yet' : ''}
              </span>
            </span>
            <span className={styles.actions}>
              {gives.includes(m.role) && !m.is_you && m.status === 'active' ? (
                <label className={styles.field}>
                  <span className={styles.small}>Role of {nameOf(m)}</span>
                  <select
                    value={m.role}
                    disabled={busy}
                    onChange={(e) =>
                      void write(() =>
                        firmClient.setRole(firm.id, m.id, e.target.value as FirmRole),
                      )
                    }
                  >
                    {gives.map((r) => (
                      <option key={r} value={r}>
                        {F.roles[r]}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              {m.is_you || gives.includes(m.role) ? (
                <button
                  type="button"
                  className={buttonClass('tertiary')}
                  aria-label={m.is_you ? 'Leave the firm' : `Remove ${nameOf(m)}`}
                  onClick={() => {
                    setError(null);
                    setEnding(m);
                  }}
                >
                  {m.is_you ? 'Leave' : m.status === 'invited' ? 'Take back' : 'Remove'}
                </button>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
      {error && !ending ? <p role="alert">{error}</p> : null}
      {gives.length > 0 ? (
        <form
          className={styles.summary}
          aria-labelledby="invite-title"
          noValidate
          onSubmit={(e) => void invite(e)}
        >
          <h2 id="invite-title" className="t-title-2">
            Add someone to the firm
          </h2>
          <div className={styles.cells}>
            <Field
              label="Mobile number"
              type="tel"
              value={phone}
              maxLength={20}
              onChange={(e) => setPhone(e.target.value)}
            />
            <SelectField
              label="Role"
              value={role}
              helper={F.roleHelp[role]}
              onChange={(e) => setRole(e.target.value as FirmRole)}
            >
              {gives.map((r) => (
                <option key={r} value={r}>
                  {F.roles[r]}
                </option>
              ))}
            </SelectField>
          </div>
          <p className={styles.muted}>{F.inviteHelp}</p>
          {invited ? <p role="status">Added. Tell them to open “Your firm” in Tatva.</p> : null}
          <div>
            <button type="submit" className={buttonClass('primary')} disabled={busy}>
              Add
            </button>
          </div>
        </form>
      ) : null}
      <Dialog
        open={ending !== null}
        destructive
        title={
          ending?.is_you ? `Leave ${firm.name}?` : `Remove ${ending ? nameOf(ending) : 'them'}?`
        }
        body={
          ending?.is_you
            ? 'You stop seeing this firm’s jobs, plans and quotes straight away. Your work stays with the firm.'
            : 'They stop seeing the firm straight away. The work they did stays with the firm.'
        }
        confirmLabel={ending?.is_you ? 'Leave' : 'Remove'}
        confirmLoadingLabel="Saving"
        submitting={busy}
        error={ending ? error : null}
        onClose={() => {
          setError(null);
          setEnding(null);
        }}
        onConfirm={() => {
          const m = ending;
          if (!m) return;
          void write(() => firmClient.endMember(firm.id, m.id)).then((ok) => {
            if (!ok) return;
            setEnding(null);
            if (m.is_you) router.replace(FIRM_PATHS.home);
          });
        }}
      />
    </>
  );
}
