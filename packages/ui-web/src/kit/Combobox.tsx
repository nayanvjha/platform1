'use client';

import {
  Fragment,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from 'react';
import styles from './Combobox.module.css';

export interface ComboboxOption {
  id: string;
  label: string;
  /** PT-06: options with the same group stand together under its name. */
  group?: string;
}

export const COMBOBOX_DEBOUNCE_MS = 200;
export const COMBOBOX_MIN_CHARS = 2;
/** A quick answer never flashes the placeholder row. */
export const COMBOBOX_SLOW_MS = 300;

const never = () => () => undefined;

/**
 * Combobox (SMC-07): a text input with a list of suggestions under it, inside a plain GET form.
 * It follows the WAI-ARIA combobox pattern with manual selection: focus stays in the input, arrows
 * move `aria-activedescendant`, Enter takes the marked option (or sends the form as typed), Escape
 * closes the list. Taking an option fills the input and sends the form. Before the script runs it
 * is an ordinary input, so the form works without it. Nothing is asked under two characters, and no
 * answer, a refusal or an empty answer simply shows nothing.
 */
export function Combobox({
  id,
  name,
  defaultValue,
  placeholder,
  maxLength,
  className,
  listLabel,
  countLabel,
  load,
  onTake,
}: {
  /** The input's id, for the caller's `<label htmlFor>`. */
  id: string;
  name: string;
  defaultValue?: string;
  placeholder?: string;
  maxLength?: number;
  /** The input's own class: the field keeps the look it has on its page. */
  className?: string;
  /** Names the list, and heads it on screen. */
  listLabel: string;
  /** What a screen reader hears when the list changes, for example "3 suggestions". */
  countLabel: (n: number) => string;
  /** Asks for suggestions. Must be stable (a module function or `useCallback`). */
  load: (text: string, signal: AbortSignal) => Promise<readonly ComboboxOption[]>;
  /** Acts on an option itself and answers true; otherwise the option fills the box and searches. */
  onTake?: (option: ComboboxOption) => boolean;
}) {
  const scripted = useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const slow = useRef<ReturnType<typeof setTimeout> | null>(null);
  const asked = useRef<AbortController | null>(null);
  const [options, setOptions] = useState<readonly ComboboxOption[]>([]);
  const [active, setActive] = useState(-1);
  const [waiting, setWaiting] = useState(false);

  /** Ends whatever is under way and closes the list: a late answer can never open it again. */
  const close = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    if (slow.current) clearTimeout(slow.current);
    asked.current?.abort();
    asked.current = null;
    setOptions([]);
    setActive(-1);
    setWaiting(false);
  }, []);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      if (slow.current) clearTimeout(slow.current);
      asked.current?.abort();
    },
    [],
  );

  const ask = (raw: string) => {
    const text = raw.trim();
    if (timer.current) clearTimeout(timer.current);
    if (text.length < COMBOBOX_MIN_CHARS) return close();
    timer.current = setTimeout(() => {
      asked.current?.abort();
      if (slow.current) clearTimeout(slow.current);
      const mine = new AbortController();
      asked.current = mine;
      slow.current = setTimeout(() => setWaiting(true), COMBOBOX_SLOW_MS);
      const show = (found: readonly ComboboxOption[]) => {
        if (asked.current !== mine) return;
        if (slow.current) clearTimeout(slow.current);
        setWaiting(false);
        setActive(-1);
        setOptions(found);
      };
      load(text, mine.signal).then(show, () => show([]));
    }, COMBOBOX_DEBOUNCE_MS);
  };

  const take = (o: ComboboxOption) => {
    const el = input.current;
    if (!el) return;
    el.value = o.label;
    close();
    if (onTake?.(o)) return;
    el.form?.requestSubmit();
  };

  const open = options.length > 0;
  const optionId = (i: number) => `${listId}-${i}`;

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // Keys that belong to an input method (Hindi and other scripts) are never ours.
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter' && active < 0) return close();
    if (!open && !waiting) return;
    const last = options.length - 1;
    const move = (to: number) => {
      e.preventDefault();
      setActive(to);
    };
    if (e.key === 'Escape') {
      // The first Escape closes the list; the browser's own "clear the box" waits for the next.
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (!open) return;
    else if (e.key === 'ArrowDown') move(active >= last ? 0 : active + 1);
    else if (e.key === 'ArrowUp') move(active <= 0 ? last : active - 1);
    else if (active < 0) return;
    else if (e.key === 'Home') move(0);
    else if (e.key === 'End') move(last);
    else if (e.key === 'Enter') {
      e.preventDefault();
      take(options[active]!);
    }
  };

  return (
    <div className={styles.field}>
      <input
        ref={input}
        id={id}
        name={name}
        type="search"
        defaultValue={defaultValue}
        maxLength={maxLength}
        placeholder={placeholder}
        className={className}
        autoComplete="off"
        {...(scripted
          ? {
              role: 'combobox',
              'aria-autocomplete': 'list' as const,
              'aria-expanded': open,
              'aria-controls': open ? listId : undefined,
              'aria-activedescendant': active >= 0 ? optionId(active) : undefined,
              onChange: (e) => ask(e.currentTarget.value),
              onKeyDown,
              onBlur: close,
            }
          : {})}
      />
      {open || waiting ? (
        <div className={styles.panel} data-testid="combobox-panel">
          <p className={styles.heading} aria-hidden="true">
            {listLabel}
          </p>
          {open ? (
            <ul id={listId} role="listbox" aria-label={listLabel} className={styles.list}>
              {options.map((o, i) => (
                // The input keeps focus and handles every key; a press is the pointer's way in.
                <Fragment key={o.id}>
                  {o.group && o.group !== options[i - 1]?.group ? (
                    // Seen here; each option says its group itself, so a list reader is not stopped.
                    <li role="presentation" aria-hidden="true" className={styles.group}>
                      {o.group}
                    </li>
                  ) : null}
                  <li
                    id={optionId(i)}
                    role="option"
                    aria-label={o.group ? `${o.label}, ${o.group}` : undefined}
                    aria-selected={i === active}
                    aria-posinset={i + 1}
                    aria-setsize={options.length}
                    className={styles.option}
                    onPointerDown={(e) => e.preventDefault()}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => take(o)}
                  >
                    {o.label}
                  </li>
                </Fragment>
              ))}
            </ul>
          ) : (
            <span className={styles.bone} aria-hidden="true" data-testid="combobox-waiting" />
          )}
        </div>
      ) : null}
      {scripted ? (
        <span role="status" className="visually-hidden">
          {open ? countLabel(options.length) : ''}
        </span>
      ) : null}
    </div>
  );
}
