'use client';

import type {
  FirmDataExport,
  FirmDeletionPreview,
  FirmPermissionNow,
  FirmPermissionPurpose,
  FirmPrivacy,
} from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { Dialog } from '@tatva/ui-web/ui/Dialog';
import { Field } from '@tatva/ui-web/ui/Field';
import { Switch } from '@tatva/ui-web/ui/Switch';
import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { dayText } from '@/lib/job-estimate';
import type { MemberResult } from '@/lib/member-api';
import styles from '../quote.module.css';
import spine from '../spine.module.css';
import { FIRM_PATHS, firmProblem } from './firm-client';
import { privacyApi, type PrivacyApi } from './privacy-api';
import { useFirmRead } from './use-firm-read';

const sizeText = (bytes: number) =>
  bytes < 1_000_000
    ? `${Math.max(1, Math.round(bytes / 1000))} KB`
    : `${(bytes / 1_000_000).toFixed(1)} MB`;
const rowsText = (n: number) => (n === 1 ? '1 record' : `${n.toLocaleString('en-IN')} records`);

/** For an owner: what the firm allows, a copy of its data, who did what, and its deletion. */
export function FirmPrivacyPage({
  firmId,
  api = privacyApi,
}: {
  firmId: string;
  api?: PrivacyApi;
}) {
  const { data, wait } = useFirmRead(useCallback(() => api.get(firmId), [api, firmId]));
  // An answer to a change is the newest state of the page.
  const [newer, setNewer] = useState<FirmPrivacy | null>(null);
  const [turn, setTurn] = useState(0);
  if (!data) return wait;
  const now = newer ?? data;
  const changed = (p: FirmPrivacy) => {
    setNewer(p);
    setTurn((n) => n + 1);
  };
  return (
    <article className={spine.page} aria-labelledby="privacy-title">
      <div className={styles.tight}>
        <div>
          <Link href={FIRM_PATHS.firm(firmId)} className={styles.source}>
            Your firm
          </Link>
        </div>
        <h1 id="privacy-title" className="t-title-1">
          Data and privacy
        </h1>
        <p className={styles.muted}>
          Your clients, plans, photos, rates and quotes belong to your firm. Here you decide what
          they may be used for.
        </p>
        <p className={styles.small}>
          The words on this page are a draft. A lawyer has not read them yet.
        </p>
      </div>
      {now.deletion ? (
        <Waiting firmId={firmId} deletion={now.deletion} api={api} onChange={changed} />
      ) : null}
      <Choices firmId={firmId} now={now} api={api} onChange={changed} />
      <Copy firmId={firmId} last={now.last_export} api={api} />
      <History key={turn} firmId={firmId} api={api} />
      {now.deletion ? null : <Delete firmId={firmId} api={api} onChange={changed} />}
    </article>
  );
}

function useWrite<T>(done: (data: T) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const write = async (work: () => Promise<MemberResult<T>>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const r = await work();
    setBusy(false);
    if (r.ok) done(r.data);
    else setError(firmProblem(r));
  };
  return { busy, error, setError, write };
}

function Choice({
  id,
  title,
  children,
  end,
}: {
  id: string;
  title: string;
  children: ReactNode;
  end: ReactNode;
}) {
  return (
    <li className={styles.row} style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
      <div className={styles.tight}>
        <h3 className="t-title-3">{title}</h3>
        <div id={id} className={styles.tight}>
          {children}
        </div>
      </div>
      <div style={{ flexShrink: 0 }}>{end}</div>
    </li>
  );
}

const answered = (a: FirmPermissionNow) =>
  a.decided_at
    ? `${a.allowed ? 'Allowed' : 'Taken back'} by ${a.decided_by ?? 'someone who has left'} on ${dayText(a.decided_at)}.`
    : 'Nobody has allowed this yet.';

function Choices({
  firmId,
  now,
  api,
  onChange,
}: {
  firmId: string;
  now: FirmPrivacy;
  api: PrivacyApi;
  onChange: (p: FirmPrivacy) => void;
}) {
  const { busy, error, write } = useWrite(onChange);
  const set = (purpose: FirmPermissionPurpose) => (allowed: boolean) =>
    void write(() => api.decide(firmId, purpose, allowed));
  return (
    <section className={styles.tight} aria-labelledby="choices">
      <h2 id="choices" className="t-title-2">
        What Tatva may do with it
      </h2>
      {error ? <p role="alert">{error}</p> : null}
      <ul className={styles.rows} data-testid="privacy-choices">
        <Choice
          id="service-text"
          title="Run the service"
          end={<span className={styles.evidence}>Needed</span>}
        >
          <p>
            Tatva stores your work and shows it to your own staff. Without this there is nothing to
            show.
          </p>
        </Choice>
        <Choice
          id="ai-text"
          title="Use Tatva AI for our work"
          end={
            <Switch
              label="Use Tatva AI for our work"
              describedBy="ai-text"
              checked={now.ai.allowed}
              disabled={busy}
              onRequest={set('ai')}
            />
          }
        >
          <p>
            Sends the words and the drawn plan of a request to the company that runs the model. The
            names of your firm, clients and staff, phone numbers and email addresses are taken out
            first. Photos are never sent. The words are emptied here after {now.ai_text_days} days.
          </p>
          {now.ai_providers.length === 0 ? (
            <p>
              Tatva has not approved any such company for firms yet, so nothing is sent even when
              this is on.
            </p>
          ) : (
            <ul className={styles.rows}>
              {now.ai_providers.map((p) => (
                <li key={p.route} className={styles.small}>
                  {p.route}. {p.use} {p.keeps} Place: {p.location} Terms read on{' '}
                  {dayText(p.read_on)}.
                </li>
              ))}
            </ul>
          )}
          <p className={styles.small}>{answered(now.ai)}</p>
        </Choice>
        <Choice
          id="support-text"
          title="Let Tatva support look in"
          end={
            <Switch
              label="Let Tatva support look in"
              describedBy="support-text"
              checked={now.support.allowed}
              disabled={busy}
              onRequest={set('support')}
            />
          }
        >
          <p>
            When you ask for help, one person of Tatva can see the names and states of your jobs for
            at most an hour, and has to write down why. They never see clients, rates or prices.
            Each look is in the list below.
          </p>
          <p className={styles.small}>{answered(now.support)}</p>
        </Choice>
        <Choice
          id="measure-text"
          title="Measure how the pages are used"
          end={<span className={styles.evidence}>Off</span>}
        >
          <p>Tatva does not measure this for firms. There is nothing to turn on.</p>
        </Choice>
        {now.measure ? (
          <Choice
            id="timing-text"
            title="Let us time tasks"
            end={
              <Switch
                label="Let us time tasks"
                describedBy="timing-text"
                checked={now.measure.allowed}
                disabled={busy}
                onRequest={set('measure')}
              />
            }
          >
            <p>
              Adds a timer to your jobs, to compare your ways of working. It keeps the times your
              staff tap, what kind of work it was, mistakes and what the use of Tatva AI cost in
              that time. No client, price or drawing is in it. Tell your staff first: nobody has to
              be timed.
            </p>
            <p>
              When you turn it off, no more is added. Times from before stay until the firm is
              deleted.
            </p>
            <p className={styles.small}>{answered(now.measure)}</p>
          </Choice>
        ) : null}
        <Choice
          id="training-text"
          title="Train models with our work"
          end={<span className={styles.evidence}>Never</span>}
        >
          <p>Your work is not used to train any model. This cannot be turned on.</p>
        </Choice>
      </ul>
    </section>
  );
}

function Copy({
  firmId,
  last,
  api,
}: {
  firmId: string;
  last: FirmDataExport | null;
  api: PrivacyApi;
}) {
  const [copy, setCopy] = useState(last);
  const { busy, error, write } = useWrite(setCopy);
  const making = copy?.status === 'queued' || copy?.status === 'building';
  const id = copy?.id;
  useEffect(() => {
    if (!making || !id) return;
    const timer = setInterval(() => {
      void api.copy(firmId, id).then((r) => {
        if (r.ok) setCopy(r.data);
      });
    }, 3000);
    return () => clearInterval(timer);
  }, [api, firmId, id, making]);
  const download = () =>
    void write(async () => {
      const r = await api.copy(firmId, id!);
      if (r.ok && r.data.url) window.location.assign(r.data.url);
      return r;
    });
  return (
    <section className={styles.summary} aria-labelledby="copy" data-testid="privacy-copy">
      <h2 id="copy" className="t-title-2">
        Take a copy of everything
      </h2>
      <p>
        One ZIP file with every list of your firm, as files Excel opens, and your photos, drawings
        and PDFs. A list inside says what is there. It holds your clients’ contacts and your rates,
        so keep it safe.
      </p>
      <p role="status">
        {!copy
          ? null
          : making
            ? 'Your copy is being made. You can leave this page.'
            : copy.status === 'ready'
              ? `Made on ${dayText(copy.created_at)}, ${sizeText(copy.byte_size ?? 0)}. It is removed on ${dayText(copy.expires_at!)}.`
              : copy.status === 'expired'
                ? 'Your last copy has been removed. You can make a new one.'
                : copy.error_code === 'too_large'
                  ? 'Your firm has more files than one copy can hold. Write to Tatva support for it.'
                  : 'The copy could not be made. Try again.'}
      </p>
      {error ? <p role="alert">{error}</p> : null}
      <div className={styles.actions}>
        {copy?.status === 'ready' ? (
          <button
            type="button"
            className={buttonClass('primary')}
            disabled={busy}
            onClick={download}
          >
            Download
          </button>
        ) : null}
        <button
          type="button"
          className={buttonClass(copy?.status === 'ready' ? 'secondary' : 'primary')}
          disabled={busy || making}
          onClick={() => void write(() => api.makeCopy(firmId))}
        >
          {copy ? 'Make a new copy' : 'Make a copy'}
        </button>
      </div>
    </section>
  );
}

function History({ firmId, api }: { firmId: string; api: PrivacyApi }) {
  const { data, wait } = useFirmRead(useCallback(() => api.history(firmId), [api, firmId]));
  const [all, setAll] = useState(false);
  if (!data) return wait;
  const shown = all ? data.data : data.data.slice(0, 8);
  return (
    <section className={styles.tight} aria-labelledby="history">
      <h2 id="history" className="t-title-2">
        Who did what
      </h2>
      <ul className={styles.rows} data-testid="privacy-history">
        {shown.map((e, i) => (
          <li key={`${e.at} ${i}`} className={styles.row}>
            <span className={styles.tight}>
              <span>
                {e.who} {e.what}
              </span>
              {e.reason ? <span className={styles.small}>Reason: {e.reason}</span> : null}
            </span>
            <span className={styles.small}>{dayText(e.at)}</span>
          </li>
        ))}
      </ul>
      {shown.length < data.data.length ? (
        <div>
          <button type="button" className={buttonClass('tertiary')} onClick={() => setAll(true)}>
            Show all {data.data.length}
          </button>
        </div>
      ) : null}
    </section>
  );
}

const backups = (days: number | null) =>
  days === null
    ? 'Backups of the database still hold the firm for a time that Tatva has not set yet.'
    : `Backups of the database still hold the firm for up to ${days} days.`;

function Delete({
  firmId,
  api,
  onChange,
}: {
  firmId: string;
  api: PrivacyApi;
  onChange: (p: FirmPrivacy) => void;
}) {
  const [preview, setPreview] = useState<FirmDeletionPreview | null>(null);
  const [name, setName] = useState('');
  const [asking, setAsking] = useState(false);
  const look = useWrite(setPreview);
  const ask = useWrite((p: FirmPrivacy) => {
    setAsking(false);
    onChange(p);
  });
  const typed = preview !== null && name.trim() === preview.firm_name.trim();
  return (
    <section className={styles.summary} aria-labelledby="delete" data-testid="privacy-delete">
      <h2 id="delete" className="t-title-2">
        Delete the firm
      </h2>
      <p>
        Removes the firm and everything it holds, for all its people. If you only want to stop
        working here, leave the firm instead: your work then stays with it.
      </p>
      {look.error ? <p role="alert">{look.error}</p> : null}
      {preview ? (
        <>
          <p>This would be deleted:</p>
          <ul className={styles.rows}>
            {preview.counts.map((c) => (
              <li key={c.what} className={styles.row} style={{ flexWrap: 'nowrap' }}>
                <span>{c.what}</span>
                <span className={styles.small} style={{ whiteSpace: 'nowrap' }}>
                  {rowsText(c.rows)}
                </span>
              </li>
            ))}
          </ul>
          <p>
            It happens {preview.wait_days} days after you ask, and any owner can stop it until then.{' '}
            {backups(preview.backup_days)}
          </p>
          <div>
            <button
              type="button"
              className={buttonClass('destructive')}
              onClick={() => {
                setName('');
                ask.setError(null);
                setAsking(true);
              }}
            >
              Delete the firm
            </button>
          </div>
        </>
      ) : (
        <div>
          <button
            type="button"
            className={buttonClass('secondary')}
            disabled={look.busy}
            onClick={() => void look.write(() => api.preview(firmId))}
          >
            See what would be deleted
          </button>
        </div>
      )}
      <Dialog
        open={asking}
        destructive
        title={`Delete ${preview?.firm_name ?? 'the firm'}?`}
        body={`All jobs, clients, plans, photos, rates and quotes go after ${preview?.wait_days ?? 0} days. Take a copy first if you may need them.`}
        confirmLabel="Ask for deletion"
        confirmLoadingLabel="Asking"
        submitting={ask.busy}
        confirmDisabled={!typed}
        error={ask.error}
        onClose={() => setAsking(false)}
        onConfirm={() => void ask.write(() => api.askDeletion(firmId, name.trim()))}
      >
        <Field
          label="Type the name of the firm"
          value={name}
          maxLength={120}
          autoComplete="off"
          onChange={(e) => setName(e.target.value)}
        />
      </Dialog>
    </section>
  );
}

function Waiting({
  firmId,
  deletion,
  api,
  onChange,
}: {
  firmId: string;
  deletion: NonNullable<FirmPrivacy['deletion']>;
  api: PrivacyApi;
  onChange: (p: FirmPrivacy) => void;
}) {
  const { busy, error, write } = useWrite(onChange);
  return (
    <section className={styles.summary} aria-labelledby="waiting" data-testid="privacy-waiting">
      <h2 id="waiting" className="t-title-2">
        This firm will be deleted on {dayText(deletion.execute_after)}
      </h2>
      <p>
        Asked for by {deletion.requested_by ?? 'an owner'} on {dayText(deletion.requested_at)}.
        Until then everything works as before. That person can read the report afterwards on{' '}
        <Link href={FIRM_PATHS.deleted(deletion.id)}>this page</Link>, so save its address.
      </p>
      {error ? <p role="alert">{error}</p> : null}
      <div>
        <button
          type="button"
          className={buttonClass('primary')}
          disabled={busy}
          onClick={() => void write(() => api.keep(firmId))}
        >
          Keep the firm
        </button>
      </div>
    </section>
  );
}

/** What was deleted, for the person who asked for it. */
export function FirmDeletedPage({
  deletionId,
  api = privacyApi,
}: {
  deletionId: string;
  api?: PrivacyApi;
}) {
  const { data, wait } = useFirmRead(useCallback(() => api.report(deletionId), [api, deletionId]));
  if (!data) return wait;
  return (
    <article className={spine.page} aria-labelledby="deleted-title">
      <h1 id="deleted-title" className="t-title-1">
        Your firm was deleted on {dayText(data.completed_at)}
      </h1>
      <ul className={styles.rows} data-testid="deletion-report">
        {data.counts.map((c) => (
          <li key={c.what} className={styles.row}>
            <span>{c.what}</span>
            <span className={styles.small}>{rowsText(c.rows)}</span>
          </li>
        ))}
      </ul>
      <p>
        {data.files_marked === 1 ? '1 file is' : `${data.files_marked} files are`} removed from
        storage in the hours after.{' '}
        {data.backups_gone_on
          ? `The last backup that holds the firm is gone on ${dayText(data.backups_gone_on)}.`
          : backups(null)}{' '}
        If a backup is ever used, the firm is deleted again before anyone can sign in.
      </p>
    </article>
  );
}
