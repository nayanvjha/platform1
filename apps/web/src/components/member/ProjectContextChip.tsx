'use client';

import { HomeProjectDetail, SpineProjectList, type SpineProject } from '@tatva/contracts';
import { Icon } from '@tatva/icons/web';
import { buttonClass } from '@tatva/ui-web';
import { Sheet } from '@tatva/ui-web/kit/Sheet';
import { Field } from '@tatva/ui-web/ui/Field';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { memberFetch } from '@/lib/member-api';
import { useProjectContext, useProjectRead, type ProjectContextLoad } from '@/lib/project-context';
import styles from './project-context-chip.module.css';

/** The phone's words (`apps/mobile/src/components/projects/ProjectChip.tsx`). */
export const PROJECT_CHIP = {
  open: (name: string) => `Open ${name}`,
  choose: 'Choose a project',
  newProject: 'New project',
  search: 'Find a project',
  noMatch: 'No project has that name.',
  unavailable: 'Project unavailable',
  loading: 'Loading your projects',
  failed: 'Your projects could not be loaded. Close this and try again.',
  name: 'Project name',
  empty: 'Give the project a name.',
  create: 'Create',
  creating: 'Creating',
  back: 'Back',
  createFailed: 'That did not work. Try again.',
  limit: (n: number) =>
    `You have ${n} home projects, the most allowed for now. Archive or delete one to start another.`,
} as const;
const C = PROJECT_CHIP;
const LIST_MAX = 20;
const SEARCH_FROM = 8;

/**
 * INT-01 FR-5 on the web: the project a tool saves into, named with its city, and a way back to it.
 * For a tool with its own project picker: this only follows the picker's choice, and says "Open"
 * because the picker beside it already shows the name. Drawn only while `mvx_project_context` is on:
 * the page asks for it, so with the switch off nothing is read.
 */
export function ProjectContextChip({ projectId }: { projectId: string | null }) {
  return <Named projectId={projectId} load={useProjectRead(projectId)} />;
}

/**
 * The same line for a page with no picker of its own: the project in `?project=`, or "Choose a
 * project", which sets it and leaves the member on the page. One that cannot be read says so and
 * another can be chosen. Needs `ProjectContextProvider` above it.
 */
export function PageProjectChip() {
  const at = useProjectContext();
  return (
    <>
      <Named projectId={at.projectId} load={at} />
      {at.status === 'none' || at.status === 'unavailable' ? (
        <ChooseProject onPick={(p) => at.choose(p.id)} />
      ) : null}
    </>
  );
}

function Named({ projectId, load }: { projectId: string | null; load: ProjectContextLoad }) {
  if (!projectId || load.status === 'none' || load.status === 'loading') return null;
  if (load.status === 'unavailable')
    return (
      <p className={styles.note} role="status">
        {C.unavailable}
      </p>
    );
  const { project, place } = load.context;
  const name = [project.name, place?.city].filter(Boolean).join(', ');
  if (!name) return null;
  return (
    <Link
      href={`/projects/${encodeURIComponent(projectId)}`}
      className={styles.chip}
      data-testid="project-context-chip"
    >
      {C.open(name)}
    </Link>
  );
}

/** "Choose a project" and its sheet: the member's own projects, and a new one last. */
export function ChooseProject({
  onPick,
  disabled = false,
}: {
  onPick: (project: { id: string; name: string }) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={styles.choose}
        disabled={disabled}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        data-testid="project-context-choose"
      >
        <Icon name="project" size={16} />
        {C.choose}
      </button>
      {open ? (
        <ChooseSheet
          onClose={() => setOpen(false)}
          onPick={(p) => {
            setOpen(false);
            onPick(p);
          }}
        />
      ) : null}
    </>
  );
}

/** Mounted only while open, so each opening reads the list again. */
function ChooseSheet({
  onClose,
  onPick,
}: {
  onClose: () => void;
  onPick: (project: { id: string; name: string }) => void;
}) {
  const [list, setList] = useState<SpineProject[] | 'failed' | null>(null);
  const [find, setFind] = useState('');
  const [making, setMaking] = useState(false);
  useEffect(() => {
    let live = true;
    void memberFetch('/me/projects', SpineProjectList).then((r) => {
      if (!live) return;
      setList(
        r.ok
          ? r.data.data.filter((p) => !p.invite_id && (p.role === 'owner' || p.role === 'editor'))
          : 'failed',
      );
    });
    return () => {
      live = false;
    };
  }, []);
  const words = find.trim().toLocaleLowerCase();
  const all = Array.isArray(list) ? list : [];
  const shown = all.filter((p) => p.name.toLocaleLowerCase().includes(words)).slice(0, LIST_MAX);
  return (
    <Sheet open title={making ? C.newProject : C.choose} onClose={onClose}>
      {making ? (
        <NewProject onBack={() => setMaking(false)} onMade={onPick} />
      ) : (
        <div className={styles.body}>
          {list === null ? <p role="status">{C.loading}</p> : null}
          {list === 'failed' ? <p role="alert">{C.failed}</p> : null}
          {all.length >= SEARCH_FROM ? (
            <Field label={C.search} value={find} onChange={(e) => setFind(e.target.value)} />
          ) : null}
          {all.length > 0 && shown.length === 0 ? <p role="status">{C.noMatch}</p> : null}
          {shown.length > 0 ? (
            <ul className={styles.list}>
              {shown.map((p) => (
                <li key={p.id}>
                  <button type="button" className={styles.row} onClick={() => onPick(p)}>
                    {p.name}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {Array.isArray(list) ? (
            <button type="button" className={styles.row} onClick={() => setMaking(true)}>
              <Icon name="add" size={20} />
              {C.newProject}
            </button>
          ) : null}
        </div>
      )}
    </Sheet>
  );
}

/** The one form that makes a project; `onBack` only where there is a list to go back to. */
export function NewProject({
  onBack,
  onMade,
}: {
  onBack?: () => void;
  onMade: (project: { id: string; name: string }) => void;
}) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const make = async () => {
    if (busy) return;
    if (!name.trim()) return setError(C.empty);
    setBusy(true);
    setError(null);
    const r = await memberFetch('/home-projects', HomeProjectDetail, {
      method: 'POST',
      body: { name: name.trim() },
    });
    setBusy(false);
    if (r.ok) return onMade({ id: r.data.id, name: r.data.name });
    setError(
      r.code === 'DESIGN_LIMIT_REACHED' ? C.limit(Number(r.details.limit ?? 20)) : C.createFailed,
    );
  };
  return (
    <form
      className={styles.body}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void make();
      }}
    >
      <Field
        label={C.name}
        value={name}
        maxLength={80}
        disabled={busy}
        onChange={(e) => setName(e.target.value)}
      />
      {error ? <p role="alert">{error}</p> : null}
      <button type="submit" className={buttonClass('primary')} disabled={busy}>
        {busy ? C.creating : C.create}
      </button>
      {onBack ? (
        <button type="button" className={buttonClass('tertiary')} disabled={busy} onClick={onBack}>
          {C.back}
        </button>
      ) : null}
    </form>
  );
}
