'use client';

import {
  ACCESSIBILITY_COPY as C,
  type AccessibilityPrefs,
  type ContrastChoice,
  type MotionChoice,
} from '@tatva/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { keepAccessibility, readKeptAccessibility } from '@/lib/accessibility';
import styles from './accessibility.module.css';
import { saveAccessibility, syncAccessibility } from './client';

type Status = 'idle' | 'saved' | 'failed';

/**
 * S-26 Accessibility settings (SMC-29). Every control is a native radio input in a labelled group.
 * A choice applies to this page at once and is then saved to the account; if the save fails it
 * stays on this device, the page says so, and it is sent again on the next visit or on "Try again".
 * The member shell draws the page's <main>.
 */
export function AccessibilityPage() {
  const [prefs, setPrefs] = useState<AccessibilityPrefs | null>(null);
  const [failed, setFailed] = useState(false);
  const [status, setStatus] = useState<Status>('idle');
  /** Saves run one after another and only the newest choice is sent, so a slow one cannot win. */
  const wanted = useRef<AccessibilityPrefs | null>(null);
  const saving = useRef(false);

  const load = useCallback(
    () =>
      syncAccessibility().then((r) => {
        const kept = readKeptAccessibility();
        if (r.ok) setPrefs(r.data);
        else if (kept) {
          setPrefs(kept.prefs);
          if (kept.pending) setStatus('failed');
        }
        setFailed(!r.ok && !kept);
      }),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const send = useCallback(async () => {
    if (saving.current) return;
    saving.current = true;
    let ok = true;
    while (wanted.current) {
      const next: AccessibilityPrefs = wanted.current;
      wanted.current = null;
      ok = (await saveAccessibility(next)).ok;
      // Only the newest choice decides what this browser keeps.
      if (!wanted.current) keepAccessibility({ prefs: next, pending: !ok });
    }
    saving.current = false;
    setStatus(ok ? 'saved' : 'failed');
  }, []);

  const change = (next: AccessibilityPrefs) => {
    setPrefs(next);
    setStatus('idle');
    keepAccessibility({ prefs: next, pending: true });
    wanted.current = next;
    void send();
  };

  if (!prefs)
    return (
      <div className={styles.page}>
        <h1 className={styles.title}>{C.title}</h1>
        {failed ? (
          <>
            <p role="alert">{C.load_failed}</p>
            <button type="button" className={styles.retry} onClick={() => void load()}>
              {C.retry}
            </button>
          </>
        ) : (
          <p className={styles.help}>{C.loading}</p>
        )}
      </div>
    );

  return (
    <div className={styles.page} data-testid="accessibility-page">
      <h1 className={styles.title}>{C.title}</h1>
      <p className={styles.help}>{C.intro}</p>
      <Choices
        name="text_step"
        label={C.text.label}
        value={String(prefs.text_step)}
        options={C.text.options.map((label, i) => [String(i), label])}
        onChange={(v) => change({ ...prefs, text_step: Number(v) })}
      />
      <Choices
        name="motion"
        label={C.motion.label}
        value={prefs.motion}
        options={Object.entries(C.motion.options)}
        onChange={(v) => change({ ...prefs, motion: v as MotionChoice })}
      />
      <Choices
        name="contrast"
        label={C.contrast.label}
        help={C.contrast.help}
        value={prefs.contrast}
        options={Object.entries(C.contrast.options)}
        onChange={(v) => change({ ...prefs, contrast: v as ContrastChoice })}
      />
      <dl className={styles.facts}>
        {[C.reader, C.keyboard].map((label) => (
          <div key={label} className={styles.fact}>
            <dt>{label}</dt>
            <dd>{C.always_on}</dd>
          </div>
        ))}
      </dl>
      <div className={styles.status}>
        <p role="status">
          {status === 'saved' ? C.saved : status === 'failed' ? C.save_failed : ''}
        </p>
        {status === 'failed' ? (
          <button type="button" className={styles.retry} onClick={() => change(prefs)}>
            {C.retry}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function Choices({
  name,
  label,
  help,
  value,
  options,
  onChange,
}: {
  name: string;
  label: string;
  help?: string;
  value: string;
  options: [string, string][];
  onChange: (value: string) => void;
}) {
  return (
    <fieldset
      className={styles.group}
      {...(help ? { 'aria-describedby': `accessibility-${name}-help` } : {})}
    >
      <legend className={styles.legend}>{label}</legend>
      {help ? (
        <p id={`accessibility-${name}-help`} className={styles.help}>
          {help}
        </p>
      ) : null}
      <div className={styles.options}>
        {options.map(([v, words]) => (
          <label key={v} className={styles.option}>
            <input
              type="radio"
              name={name}
              value={v}
              checked={value === v}
              onChange={() => onChange(v)}
            />
            <span>{words}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
