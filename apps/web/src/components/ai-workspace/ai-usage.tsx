'use client';

/*
 * AI-10 (SCR-37, `mvx_ai_allowance`) on the web: what is left of the allowance, what a press costs,
 * how long a picture usually takes, and what each recent run used. Counts only, never a price. The
 * same words as the phone (`AI_USAGE_COPY`).
 */

import {
  AI_USAGE_COPY as C,
  AiAllowance,
  AiMemberUsage,
  allowanceLine,
  costLine,
  usageLine,
  type AiAllowanceEntry,
} from '@tatva/contracts';
import { Icon } from '@tatva/icons/web';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { buttonClass } from '@/components/ui/button-class';
import { memberFetch } from '@/lib/member-api';
import { NotAvailable } from '@/components/states/NotAvailable';
import { NOT_AVAILABLE_COPY } from '@/lib/web-features';
import { USAGE_PATH, WORKSPACE_PATH } from './paths';
import { switchOn } from './studio-ux';
import { shortDate, type GenState } from './workspace-model';
import { WorkspaceFrame } from './WorkspaceFrame';
import styles from './workspace.module.css';

type Load<T> = { kind: 'loading' } | { kind: 'ready'; data: T } | { kind: 'failed' };

/** One of the two reads; nothing is asked for while `enabled` is false. `key` asks again. */
function useRead<T>(
  enabled: boolean,
  key: string,
  read: () => ReturnType<typeof memberFetch<T>>,
): Load<T> {
  const [load, setLoad] = useState<Load<T>>({ kind: 'loading' });
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void read().then((r) => {
      if (!live) return;
      // A refresh that fails keeps the numbers already on the screen.
      setLoad((old) =>
        r.ok ? { kind: 'ready', data: r.data } : old.kind === 'ready' ? old : { kind: 'failed' },
      );
    });
    return () => {
      live = false;
    };
    // `read` is one of the two constants below, so it never changes.
  }, [enabled, key]);
  return load;
}
const readAllowance = () => memberFetch('/ai/allowance', AiAllowance);
const readUsage = () => memberFetch('/ai/usage', AiMemberUsage);

/** The room design allowance and the usual time, read again whenever `key` changes. */
export function useDesignAllowance(
  enabled: boolean,
  key: string,
): { entry: AiAllowanceEntry | null; typicalSeconds: number | null } {
  const allowance = useRead(enabled, key, readAllowance);
  const usage = useRead(enabled, 'once', readUsage);
  return {
    entry:
      allowance.kind === 'ready'
        ? (allowance.data.capabilities.find((c) => c.capability === 'room_redesign') ?? null)
        : null,
    typicalSeconds:
      usage.kind === 'ready'
        ? (usage.data.typical.find((x) => x.capability === 'room_redesign')?.seconds ?? null)
        : null,
  };
}

/** The Generate line in the allowance words: only where the button can make a design. */
export function withAllowance(gen: GenState, on: boolean, entry: AiAllowanceEntry | null) {
  if (!on || !['generate', 'retry', 'consent'].includes(gen.action)) return gen;
  return { ...gen, line: costLine(entry, entry ? shortDate(entry.next_free_at) : null) };
}

export function UsagePage() {
  return (
    <WorkspaceFrame title={C.title} here={USAGE_PATH} allowGuest={false}>
      {(ctx) =>
        switchOn(ctx.features, 'mvx_ai_allowance') ? (
          <UsageView />
        ) : (
          <NotAvailable
            title={NOT_AVAILABLE_COPY.title}
            code={NOT_AVAILABLE_COPY.code}
            action={<Link href={WORKSPACE_PATH}>{NOT_AVAILABLE_COPY.action}</Link>}
          >
            {NOT_AVAILABLE_COPY.body}
          </NotAvailable>
        )
      }
    </WorkspaceFrame>
  );
}

export function UsageView() {
  const [tries, setTries] = useState(0);
  const allowance = useRead(true, `a${tries}`, readAllowance);
  const usage = useRead(true, `u${tries}`, readUsage);
  const retry = useCallback(() => setTries((n) => n + 1), []);
  const entries = allowance.kind === 'ready' ? allowance.data.capabilities : [];
  return (
    <div className={styles.home} data-usage="">
      <h1 className="t-title-1">{C.title}</h1>
      {allowance.kind === 'failed' || usage.kind === 'failed' ? (
        <div role="alert">
          <p>{C.loadFailed}</p>
          <Button variant="secondary" onClick={retry}>
            {C.retry}
          </Button>
        </div>
      ) : null}
      {allowance.kind === 'ready' && entries.length === 0 ? <p>{C.noLimit}</p> : null}
      {entries.map((e) => (
        <p
          key={e.capability}
          data-usage-left={e.capability}
          className={e.remaining <= e.warn_at ? styles.usageLow : undefined}
        >
          {e.remaining <= e.warn_at ? <Icon name="score" size={16} /> : null}
          {allowanceLine(e, shortDate(e.next_free_at))}
        </p>
      ))}
      {entries.some((e) => e.remaining === 0) ? (
        <p>
          <Link className={buttonClass('secondary')} href={WORKSPACE_PATH}>
            {C.savedDesigns}
          </Link>
        </p>
      ) : null}
      <section aria-labelledby="usage-recent">
        <h2 id="usage-recent" className="t-title-3">
          {C.recent}
        </h2>
        {usage.kind === 'ready' && usage.data.runs.length === 0 ? <p>{C.empty}</p> : null}
        {usage.kind === 'ready' && usage.data.runs.length > 0 ? (
          <ul>
            {usage.data.runs.map((r) => (
              <li key={r.run_id} data-usage-run={r.use}>
                {C.kinds[r.capability]}, {shortDate(r.at)}: {usageLine(r)}
              </li>
            ))}
          </ul>
        ) : null}
      </section>
      <section aria-labelledby="usage-how">
        <h2 id="usage-how" className="t-title-3">
          {C.how}
        </h2>
        {C.howLines.map((l) => (
          <p key={l} className={styles.help}>
            {l}
          </p>
        ))}
      </section>
    </div>
  );
}
