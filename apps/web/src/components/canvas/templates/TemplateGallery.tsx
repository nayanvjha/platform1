'use client';

import type { BoardCard, CanvasTemplate, CanvasTemplateFull } from '@tatva/contracts';
import { ROOM_LABEL, scene } from '@tatva/core';
import { DialogFrame } from '@tatva/ui-web/kit/DialogFrame';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { listTemplates, readTemplate } from '../canvas-client';
import { TemplatePreview, TemplateThumb } from './TemplatePreview';
import {
  cardName,
  CATEGORY_LABEL,
  filterOptions,
  filterTemplates,
  matchWords,
  NO_FILTER,
  placeWords,
  roomWords,
  type TemplateFilter,
} from './template-model';
import canvas from '../canvas.module.css';
import styles from './templates.module.css';

/**
 * SMC-02 (S-11): the template gallery, on its own page and in the editor's Templates panel. Filters
 * hold only choices that have a template; a chosen board puts the closest ones first (the server's
 * order, by code). Arrow keys move between cards, Enter opens the preview, Escape closes it and
 * gives the card its focus back.
 */
export function TemplateGallery({
  boards,
  board,
  onBoard,
  use,
  compact = false,
  onBlank,
}: {
  boards: readonly BoardCard[];
  board: string | null;
  onBoard: (id: string | null) => void;
  /** What "Use this template" does; a refusal answers the words to show. */
  use: (t: CanvasTemplate) => Promise<string | null>;
  /** In the editor's panel: search and room only, so the templates themselves stay in view. */
  compact?: boolean;
  /** MB-02: nothing fits the mix, so the same answers start a blank page. Absent while its switch is off. */
  onBlank?: (filter: TemplateFilter) => void;
}) {
  const [read, setRead] = useState<{
    board: string | null;
    list: CanvasTemplate[] | null;
    failed: boolean;
  }>({ board: null, list: null, failed: false });
  const [tries, setTries] = useState(0);
  const [filter, setFilter] = useState<TemplateFilter>(NO_FILTER);
  const [open, setOpen] = useState<CanvasTemplate | null>(null);
  const grid = useRef<HTMLUListElement>(null);

  useEffect(() => {
    let live = true;
    void listTemplates(board ?? undefined).then((r) => {
      if (live) setRead({ board, list: r.ok ? r.data.data : null, failed: !r.ok });
    });
    return () => {
      live = false;
    };
  }, [board, tries]);

  const list = read.list;
  const options = useMemo(() => filterOptions(list ?? []), [list]);
  const shown = useMemo(() => filterTemplates(list ?? [], filter), [list, filter]);
  const set = (f: Partial<TemplateFilter>) => setFilter((cur) => ({ ...cur, ...f }));

  if (read.failed)
    return (
      <div role="alert" className={styles.note}>
        <p>The templates could not load.</p>
        <Button variant="secondary" onClick={() => setTries((n) => n + 1)}>
          Try again
        </Button>
      </div>
    );
  if (!list)
    return (
      <div className={compact ? styles.gridCompact : styles.grid}>
        <Skeleton variant="card" label="Loading templates" />
        <Skeleton variant="card" label="" />
      </div>
    );
  if (!list.length)
    return (
      <p className={styles.note} data-testid="templates-empty">
        Templates are on their way. Until then, start from a blank page.
      </p>
    );

  const move = (e: React.KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 0, ArrowUp: 0 }[e.key];
    if (step === undefined || !grid.current) return;
    const cards = [...grid.current.querySelectorAll<HTMLButtonElement>('button')];
    const at = cards.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    const top = cards[0]!.getBoundingClientRect().top;
    const perRow = Math.max(1, cards.filter((c) => c.getBoundingClientRect().top === top).length);
    const by = step || (e.key === 'ArrowDown' ? perRow : -perRow);
    const next = cards[at + by];
    if (next) {
      e.preventDefault();
      next.focus();
    }
  };

  return (
    <>
      <div className={styles.filters} role="search" aria-label="Find a template">
        <label>
          <span>Search</span>
          <input
            type="search"
            value={filter.text}
            onChange={(e) => set({ text: e.target.value })}
            placeholder="Living room, Japandi"
          />
        </label>
        {options.rooms.length > 1 ? (
          <Choice
            label="Room"
            all="All rooms"
            value={filter.room}
            onChange={(room) => set({ room: room as TemplateFilter['room'] })}
            options={options.rooms.map((r) => [r, ROOM_LABEL[r]])}
          />
        ) : null}
        {options.styles.length > 1 && !compact ? (
          <Choice
            label="Style"
            all="All styles"
            value={filter.style}
            onChange={(style) => set({ style })}
            options={options.styles}
          />
        ) : null}
        {onBlank && options.sizes.length > 1 && !compact ? (
          <Choice
            label="Page"
            all="All pages"
            value={filter.size ?? null}
            onChange={(size) => set({ size: size as TemplateFilter['size'] })}
            options={options.sizes}
          />
        ) : null}
        {options.categories.length > 1 && !compact ? (
          <Choice
            label="Kind"
            all="All kinds"
            value={filter.category}
            onChange={(c) => set({ category: c as TemplateFilter['category'] })}
            options={options.categories.map((c) => [c, CATEGORY_LABEL[c]])}
          />
        ) : null}
        {boards.length && !compact ? (
          <Choice
            label="Closest to my board"
            all="Any order"
            value={board}
            onChange={onBoard}
            options={boards.map((b) => [b.id, b.name])}
          />
        ) : null}
      </div>
      <p className="visually-hidden" role="status">
        {shown.length === 1 ? '1 template' : `${shown.length} templates`}
      </p>
      {shown.length ? (
        <ul
          ref={grid}
          className={compact ? styles.gridCompact : styles.grid}
          onKeyDown={move}
          data-testid="template-grid"
        >
          {shown.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                className={styles.card}
                aria-label={cardName(t)}
                onClick={() => setOpen(t)}
              >
                <TemplateThumb id={t.id} />
                <span className={styles.cardTitle}>{t.title}</span>
                <span className={canvas.muted}>{roomWords(t)}</span>
                {board && read.board === board && matchWords(t) ? (
                  <span className={canvas.muted}>{matchWords(t)}</span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className={styles.note}>
          {onBlank ? (
            <>
              <p>No template for this mix yet. Start blank with this brief.</p>
              <Button onClick={() => onBlank(filter)}>Start blank with this brief</Button>
            </>
          ) : (
            <p>No templates match.</p>
          )}
          <Button variant="secondary" onClick={() => setFilter(NO_FILTER)}>
            Clear filters
          </Button>
        </div>
      )}
      <PreviewDialog template={open} onClose={() => setOpen(null)} use={use} />
    </>
  );
}

function Choice({
  label,
  all,
  value,
  onChange,
  options,
}: {
  label: string;
  all: string;
  value: string | null;
  onChange: (v: string | null) => void;
  options: readonly (readonly [string, string])[];
}) {
  return (
    <label>
      <span>{label}</span>
      <select value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">{all}</option>
        {options.map(([v, words]) => (
          <option key={v} value={v}>
            {words}
          </option>
        ))}
      </select>
    </label>
  );
}

function PreviewDialog({
  template,
  onClose,
  use,
}: {
  template: CanvasTemplate | null;
  onClose: () => void;
  use: (t: CanvasTemplate) => Promise<string | null>;
}) {
  return (
    <DialogFrame
      open={!!template}
      title={template?.title ?? ''}
      onClose={onClose}
      classNames={{ dialog: styles.dialog }}
    >
      {template ? <PreviewBody key={template.id} template={template} use={use} /> : null}
    </DialogFrame>
  );
}

function PreviewBody({
  template,
  use,
}: {
  template: CanvasTemplate;
  use: (t: CanvasTemplate) => Promise<string | null>;
}) {
  const [full, setFull] = useState<CanvasTemplateFull | 'gone' | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  useEffect(() => {
    let live = true;
    void readTemplate(template.id).then((r) => {
      if (live) setFull(r.ok ? r.data : 'gone');
    });
    return () => {
      live = false;
    };
  }, [template.id]);
  if (full === 'gone')
    return <p role="alert">This template is no longer available. Close this and pick another.</p>;
  const places = full ? placeWords(full.elements) : null;
  return (
    <>
      <div
        className={styles.preview}
        // The box takes the page's own shape, so a wide page leaves no empty band on a phone.
        style={{
          aspectRatio: template.page
            ? `${template.page.width_mm} / ${template.page.height_mm}`
            : undefined,
        }}
      >
        {full ? (
          <TemplatePreview full={full} variant="display" />
        ) : (
          <Skeleton variant="image" label="Loading the template" />
        )}
      </div>
      <p className={styles.line}>
        {[
          roomWords(template),
          ...template.styles.map((s) => s.name),
          template.page ? scene.pageWords(template.page) : null,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {places ? <p className={styles.line}>{places}</p> : null}
      <p className={styles.line}>You get your own copy. Changing it never changes the template.</p>
      <div className={canvas.dialogActions}>
        <Button
          disabled={busy || !full}
          onClick={() => {
            setBusy(true);
            void use(template).then((words) => {
              setBusy(false);
              setNote(words ?? '');
            });
          }}
        >
          {busy ? 'Making your canvas' : 'Use this template'}
        </Button>
      </div>
      {note ? (
        <p role="alert" className={styles.error}>
          {note}
        </p>
      ) : null}
    </>
  );
}
