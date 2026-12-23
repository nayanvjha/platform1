'use client';

/*
 * AI-03 (FR-1, FR-2, FR-5 to FR-7; behind `mvx_ai_looks`): the looks on the web, the same words and
 * order as the phone (`looks.ts` in contracts). Cards for Auto and the first six looks, tested ones
 * first; "See all 15" adds the rest under "More looks (early)". A card opens the look; only "Use
 * this look" chooses it. The words and colours come from the bundled style specs, so the cards show
 * at once and stay when the library cannot be read; choosing needs the library's id.
 */

import {
  LOOKS_COPY as COPY,
  VASTU_INTERPRETATIONS_NOTE,
  VastuWallFacing,
  allLooks,
  firstLooks,
  presetFor,
  roomPhrase,
  type AppFeatures,
  type Look,
  type StyleSlug,
  type WorkspaceBudgetBand,
  type WorkspaceRoomOptions,
  type WorkspaceRoomType,
} from '@tatva/contracts';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { featureState } from '@/components/ai-helpers/ai-model';
import { Dialog } from '@/components/ui/Dialog';
import { RadioGroup, type Choice } from './RadioGroup';
import type { StyleLoad } from './StylePicker';
import { readPresets, readRoomOptions, saveRoomOptions } from './workspace-client';
import { t } from './workspace-copy';
import styles from './workspace.module.css';

export const looksOn = (f: AppFeatures) =>
  featureState(f, 'ai_workspace') === 'on' && featureState(f, 'mvx_ai_looks') === 'on';

export interface LooksState {
  tested: readonly StyleSlug[];
}

/** The tested list; a failed read leaves it empty, so no look is called tested without the server. */
export function useLooks(enabled: boolean): LooksState | null {
  const [tested, setTested] = useState<readonly StyleSlug[]>([]);
  useEffect(() => {
    if (!enabled) return;
    const ctrl = new AbortController();
    void readPresets({ signal: ctrl.signal }).then((r) => {
      if (!ctrl.signal.aborted && r.ok) setTested(r.data.tested_styles);
    });
    return () => ctrl.abort();
  }, [enabled]);
  return useMemo(() => (enabled ? { tested } : null), [enabled, tested]);
}

function Strip({ colours }: { colours: readonly string[] }) {
  // The look's own words name the palette.
  return (
    <span className={styles.lookStrip} aria-hidden="true">
      {colours.map((hex, i) => (
        <span key={`${hex}-${i}`} style={{ backgroundColor: hex }} />
      ))}
    </span>
  );
}

function Card({
  look,
  on = false,
  disabled = false,
  onOpen,
}: {
  look: Look;
  on?: boolean;
  disabled?: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      className={styles.lookCard}
      aria-label={on ? `${look.label}, ${COPY.using}` : look.label}
      aria-haspopup="dialog"
      data-look={look.slug}
      data-early={look.early || undefined}
      data-on={on || undefined}
      disabled={disabled}
      onClick={onOpen}
    >
      <Strip colours={look.strip} />
      <span className={styles.lookName}>
        <span>{look.name}</span>
        <span className={styles.styleMeta}>{look.early ? COPY.early : COPY.tested}</span>
      </span>
      <span>{look.summary}</span>
      <span className={styles.styleMeta}>{COPY.bestFor(look.bestFor)}</span>
      <span className={styles.styleMeta}>{COPY.notWith(look.notWith)}</span>
    </button>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <h3 className={styles.label}>{title}</h3>
      <div className={styles.lookGrid}>{children}</div>
    </>
  );
}

/** The tested looks, then the early ones under their own heading. */
export function LookList({
  looks,
  chosen = null,
  disabled = false,
  onOpen,
}: {
  looks: readonly Look[];
  chosen?: StyleSlug | null;
  disabled?: boolean;
  onOpen: (slug: StyleSlug) => void;
}) {
  return (
    <div className={styles.dialogFields} data-looks-all="">
      {[
        { title: COPY.testedTitle, items: looks.filter((l) => !l.early) },
        { title: COPY.earlyTitle, items: looks.filter((l) => l.early) },
      ]
        .filter((g) => g.items.length > 0)
        .map((g) => (
          <Group key={g.title} title={g.title}>
            {g.items.map((l) => (
              <Card
                key={l.slug}
                look={l}
                on={l.slug === chosen}
                disabled={disabled}
                onOpen={() => onOpen(l.slug)}
              />
            ))}
          </Group>
        ))}
    </div>
  );
}

function Lines({ title, items }: { title: string; items: readonly string[] }) {
  return (
    <>
      <h3 className={styles.label}>{title}</h3>
      <ul className={styles.whyList}>
        {items.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
    </>
  );
}

/** One look in full; the host says what its button does. */
export function LookDialog({
  look,
  confirmLabel,
  confirmDisabled = false,
  onConfirm,
  onClose,
}: {
  look: Look | null;
  confirmLabel: string;
  confirmDisabled?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={look !== null}
      title={look?.name ?? COPY.title}
      body={look?.summary}
      confirmLabel={confirmLabel}
      confirmDisabled={confirmDisabled}
      onConfirm={onConfirm}
      onClose={onClose}
    >
      {look ? (
        <div className={styles.dialogFields} data-look-detail={look.slug}>
          <Strip colours={look.strip} />
          <p className={styles.help}>
            {look.early ? `${COPY.early}. ${COPY.earlyHint}` : COPY.tested}
          </p>
          <Lines title={COPY.materials} items={look.materials} />
          <Lines title={COPY.furniture} items={look.furniture} />
          <Lines title={COPY.lighting} items={look.lighting} />
          <Lines title={COPY.india} items={look.india} />
          <p className={styles.help}>{COPY.bestFor(look.bestFor)}</p>
          <p className={styles.help}>{COPY.notWith(look.notWith)}</p>
        </div>
      ) : null}
    </Dialog>
  );
}

/** The looks inside a design's settings. */
export function LooksPicker({
  looks: state,
  load,
  value,
  onChange,
  onRetry,
  readingDone,
  disabled,
}: {
  looks: LooksState;
  load: StyleLoad;
  value: string | null;
  onChange: (id: string | null) => void;
  onRetry: () => void;
  readingDone: boolean;
  disabled: boolean;
}) {
  const looks = useMemo(() => allLooks(state.tested), [state.tested]);
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<StyleSlug | null>(null);
  const chosen = load.items.find((i) => i.id === value)?.slug ?? null;
  const look = looks.find((l) => l.slug === open) ?? null;
  const id = load.items.find((i) => i.slug === open)?.id ?? null;
  return (
    <div className={styles.dialogFields} data-looks="">
      <button
        type="button"
        className={styles.lookCard}
        aria-pressed={value === null}
        data-look="auto"
        data-on={value === null || undefined}
        disabled={disabled}
        onClick={() => onChange(null)}
      >
        <span className={styles.lookName}>{load.auto?.label ?? t('ws.settings.auto')}</span>
        <span className={styles.styleMeta}>
          {load.auto?.description ??
            (readingDone ? t('ws.style.auto_reading') : t('ws.style.auto_no_reading'))}
        </span>
      </button>
      {all ? (
        <LookList looks={looks} chosen={chosen} onOpen={setOpen} />
      ) : (
        <div className={styles.lookGrid}>
          {firstLooks(looks, chosen).map((l) => (
            <Card key={l.slug} look={l} on={l.slug === chosen} onOpen={() => setOpen(l.slug)} />
          ))}
        </div>
      )}
      <button
        type="button"
        className={styles.linkButton}
        aria-expanded={all}
        data-looks-toggle=""
        onClick={() => setAll((v) => !v)}
      >
        {all ? t('ws.style.show_less') : COPY.seeAll(looks.length)}
      </button>
      {load.state === 'failed' ? (
        <div className={styles.row} data-styles-failed="">
          <p className={styles.help} role="status">
            {COPY.offline}
          </p>
          <button type="button" className={styles.iconButton} onClick={onRetry}>
            {COPY.retry}
          </button>
        </div>
      ) : null}
      <LookDialog
        look={look}
        confirmLabel={open !== null && open === chosen ? COPY.using : COPY.use}
        confirmDisabled={disabled || !id || open === chosen}
        onConfirm={() => {
          if (id) onChange(id);
          setOpen(null);
        }}
        onClose={() => setOpen(null)}
      />
    </div>
  );
}

/** FR-4, FR-5: what choosing this room filled in, and for a pooja room what never changes. */
export function PresetNote({
  room,
  settingsHref,
  onSettings,
}: {
  room: WorkspaceRoomType | undefined;
  /** Where every setting is: another page, or a section of this one. */
  settingsHref?: string;
  onSettings?: () => void;
}) {
  const preset = presetFor(room);
  if (!preset) return null;
  return (
    <div role="status" data-preset-note="">
      <p className={styles.help}>
        {COPY.presetChosen(roomPhrase(preset.room_type))}{' '}
        {settingsHref ? (
          <a className={styles.linkButton} href={settingsHref}>
            {COPY.allSettings}
          </a>
        ) : onSettings ? (
          <button type="button" className={styles.linkButton} onClick={onSettings}>
            {COPY.allSettings}
          </button>
        ) : null}
      </p>
      {preset.protected.length > 0 ? (
        <p className={styles.help} data-preset-protected="">
          {COPY.poojaProtected}
        </p>
      ) : null}
    </div>
  );
}

// ---- budget feel and the wall's direction (the phone's RR-8 room options) ---------------------------

export interface RoomOptionsControl {
  options: WorkspaceRoomOptions | null;
  saving: boolean;
  failed: boolean;
  setBand: (band: WorkspaceBudgetBand | null) => void;
  setFacing: (facing: VastuWallFacing) => void;
}

/** Read again when `refreshKey` changes (the Vastu switch or the room was saved). */
export function useRoomOptions(
  projectId: string,
  refreshKey: string,
  enabled: boolean,
): RoomOptionsControl | null {
  const [options, setOptions] = useState<WorkspaceRoomOptions | null>(null);
  const [state, setState] = useState<'idle' | 'saving' | 'failed'>('idle');
  useEffect(() => {
    if (!enabled) return;
    const ctrl = new AbortController();
    void readRoomOptions(projectId, { signal: ctrl.signal }).then((r) => {
      if (!ctrl.signal.aborted && r.ok) setOptions(r.data);
    });
    return () => ctrl.abort();
  }, [projectId, refreshKey, enabled]);
  const save = useCallback(
    async (patch: Parameters<typeof saveRoomOptions>[1]) => {
      setState('saving');
      const r = await saveRoomOptions(projectId, patch);
      if (r.ok) setOptions(r.data);
      setState(r.ok ? 'idle' : 'failed');
    },
    [projectId],
  );
  return enabled
    ? {
        options,
        saving: state === 'saving',
        failed: state === 'failed',
        setBand: (budget_band) => void save({ budget_band }),
        setFacing: (wall_facing) => void save({ wall_facing }),
      }
    : null;
}

const BANDS: readonly Choice<WorkspaceBudgetBand | null>[] = [
  { value: null, label: 'Not set' },
  { value: 'simple', label: 'Simple' },
  { value: 'mid', label: 'Mid' },
  { value: 'premium', label: 'Premium' },
];

/** FR-6: a feel, never an amount. */
export function BudgetFeel({
  control,
  disabled,
}: {
  control: RoomOptionsControl;
  disabled: boolean;
}) {
  if (!control.options) return null;
  return (
    <div data-budget-feel="">
      <p className={styles.label}>{COPY.budgetTitle}</p>
      <RadioGroup
        label={COPY.budgetTitle}
        kind="segment"
        choices={BANDS}
        value={control.options.budget_band}
        onChange={control.setBand}
        disabled={disabled || control.saving}
      />
      <p className={styles.help}>{COPY.budgetHelp}</p>
      <p className={styles.error} role="status">
        {control.failed ? 'That choice could not be saved. Try again.' : ''}
      </p>
    </div>
  );
}

const FACING: Readonly<Record<VastuWallFacing, string>> = {
  n: 'North',
  ne: 'North-east',
  e: 'East',
  se: 'South-east',
  s: 'South',
  sw: 'South-west',
  w: 'West',
  nw: 'North-west',
  unsure: 'Not sure',
};

/** FR-7: the direction the person gives (Tatva never guesses it), its lines and the note. */
export function VastuFacing({
  control,
  disabled,
}: {
  control: RoomOptionsControl;
  disabled: boolean;
}) {
  const { options } = control;
  if (!options) return null;
  return (
    <div data-vastu-facing="">
      <p className={styles.label}>Which way does this wall face?</p>
      <RadioGroup<VastuWallFacing | null>
        label="Which way does this wall face?"
        choices={[
          ...(options.wall_facing === null ? [{ value: null, label: 'Not chosen' }] : []),
          ...VastuWallFacing.options.map((v) => ({ value: v, label: FACING[v] })),
        ]}
        value={options.wall_facing}
        onChange={(v) => {
          if (v) control.setFacing(v);
        }}
        disabled={disabled || control.saving}
      />
      {options.vastu?.lines.length ? (
        <ul className={styles.whyList} data-vastu-lines="">
          {options.vastu.lines.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      ) : null}
      <p className={styles.meta} data-vastu-note="">
        {options.vastu?.note ?? VASTU_INTERPRETATIONS_NOTE}
      </p>
    </div>
  );
}
