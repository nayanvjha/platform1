'use client';

import { FIRM_WORDS as F } from '@tatva/contracts';
import { buttonClass } from '@tatva/ui-web';
import { Field } from '@tatva/ui-web/ui/Field';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import styles from '../quote.module.css';
import spine from '../spine.module.css';
import { FIRM_PATHS, firmClient, firmProblem } from './firm-client';
import { useFirmRead } from './use-firm-read';

/** The firms a person works in, the ones that invited them, and starting one. */
export function FirmHome() {
  const router = useRouter();
  const { data, again, wait } = useFirmRead(firmClient.list);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const only =
    data && data.firms.length === 1 && data.invites.length === 0 ? data.firms[0]!.id : null;
  // With one firm there is nothing to choose.
  useEffect(() => {
    if (only) router.replace(FIRM_PATHS.firm(only));
  }, [only, router]);
  if (!data) return wait;
  const start = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setError('Enter the business name.');
    setBusy(true);
    const r = await firmClient.create(name.trim());
    setBusy(false);
    if (!r.ok) return setError(firmProblem(r));
    router.push(FIRM_PATHS.firm(r.data.id));
  };
  const answer = async (id: string, yes: boolean) => {
    setBusy(true);
    setError(null);
    const r = await firmClient.answer(id, yes);
    setBusy(false);
    if (!r.ok) setError(firmProblem(r));
    again();
  };
  return (
    <article className={spine.page} aria-labelledby="firms-title">
      <h1 id="firms-title" className="t-title-1">
        {data.firms.length > 1 ? 'Your firms' : F.title}
      </h1>
      {data.invites.map((i) => (
        <section
          key={i.id}
          className={styles.summary}
          aria-label={`Invitation from ${i.firm_name}`}
        >
          <p>
            {i.invited_by ?? 'Someone'} asks you to join {i.firm_name} as{' '}
            {F.roles[i.role].toLowerCase()}.
          </p>
          <p className={styles.small}>{F.roleHelp[i.role]}</p>
          <div className={styles.actions}>
            <button
              type="button"
              className={buttonClass('primary')}
              disabled={busy}
              onClick={() => void answer(i.id, true)}
            >
              Join {i.firm_name}
            </button>
            <button
              type="button"
              className={buttonClass('secondary')}
              disabled={busy}
              onClick={() => void answer(i.id, false)}
            >
              Decline
            </button>
          </div>
        </section>
      ))}
      {data.firms.length > 0 ? (
        <ul className={styles.rows}>
          {data.firms.map((f) => (
            <li key={f.id} className={styles.row}>
              <Link href={FIRM_PATHS.firm(f.id)} className={styles.source}>
                {f.name}
              </Link>
              <span className={styles.small}>{F.roles[f.role]}</span>
            </li>
          ))}
        </ul>
      ) : (
        <form className={styles.stack} noValidate onSubmit={(e) => void start(e)}>
          <p className={styles.muted}>{F.startHelp}</p>
          <Field
            label="Business name"
            value={name}
            maxLength={120}
            onChange={(e) => setName(e.target.value)}
          />
          <div className={styles.actions}>
            <button type="submit" className={buttonClass('primary')} disabled={busy}>
              Start your firm
            </button>
          </div>
        </form>
      )}
      {error ? <p role="alert">{error}</p> : null}
    </article>
  );
}
