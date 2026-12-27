'use client';

import {
  ASK_CONCEPT_COPY,
  CONSULTATION_CONCEPTS_MAX,
  ENQUIRY_SHARE_MAX_BOARDS,
  ENQUIRY_SHARE_MAX_PLANS,
  HomeProjectDetail,
  ProjectAssetList,
  SpineProjectList,
  type SpineProject,
} from '@tatva/contracts';
import { type ReactNode, useEffect, useState } from 'react';
import { selectionsClient } from '@/components/member/UseInProject';
import { memberFetch } from '@/lib/member-api';
import { memberImageSrc } from '@/lib/project-spine';
import styles from '../plan-studio/studio.module.css';
import { CONSULT_COPY } from './consultation-copy';
import {
  NO_PROJECT,
  NO_TICKS,
  projectBody,
  type ProjectBody,
  type ShareOptions,
  type Ticks,
} from './consultation-project';
import { BoardPreview, ConceptPreview, PlanPreview, useBoardCards } from './SharePreview';

const enc = encodeURIComponent;

/** What the project really has to share; null when it cannot be read. */
async function loadOptions(projectId: string, concepts: boolean): Promise<ShareOptions | null> {
  const assets = (q: string) =>
    memberFetch(`/home-projects/${enc(projectId)}/assets?${q}&limit=60`, ProjectAssetList);
  const [detail, boards, made] = await Promise.all([
    memberFetch(`/home-projects/${enc(projectId)}`, HomeProjectDetail),
    assets('kind=board'),
    concepts ? assets('kind=redesign_version&made_with_ai=true') : null,
  ]);
  if (!boards.ok || (made && !made.ok)) return null;
  // Plan Studio off (404): the project simply offers no brief and no plans, as on the phone.
  if (!detail.ok && detail.status !== 404) return null;
  const items = (list: ProjectAssetList) =>
    list.data
      .filter((a) => a.available && a.ref_id)
      .map((a) => ({
        id: a.ref_id!,
        title: a.title,
        ...(a.kind === 'redesign_version' && a.file_id
          ? { picture: memberImageSrc(a, 'thumb') }
          : {}),
      }));
  return {
    brief: detail.ok && detail.data.brief !== null,
    boards: items(boards.data),
    plans: detail.ok
      ? detail.data.plans
          .filter((p) => p.current_version >= 1)
          .map((p) => ({
            id: p.id,
            title: `${p.title}, version ${p.current_version}`,
            version: p.current_version,
          }))
      : [],
    concepts: made?.ok ? items(made.data) : [],
  };
}

/**
 * HZ-09 FR-2 and FR-3 on the web: the member's own project behind the request. Linking it is seen by
 * the member only. "Update my project too" and every item to share start unticked; what is not ticked
 * is never sent. Draws nothing for a guest or a member with no project.
 */
export function ProjectPart({
  share,
  concepts,
  startWith = null,
  conceptId = null,
  onChange,
}: {
  /** `enquiry_project_share` is on. */
  share: boolean;
  /** Tatva AI concepts can be shared too. */
  concepts: boolean;
  /** The project the member came from. One they cannot edit links no project, never another one. */
  startWith?: string | null;
  /**
   * AI-12 FR-9: the Tatva AI picture the member asked a professional about. It starts ticked on the
   * project it is in; when it is in none, one press saves it there first.
   */
  conceptId?: string | null;
  onChange: (body: ProjectBody) => void;
}) {
  const [projects, setProjects] = useState<SpineProject[]>([]);
  const [id, setId] = useState('');
  const [update, setUpdate] = useState(false);
  const [loaded, setLoaded] = useState<{ id: string; options: ShareOptions | null } | null>(null);
  const [ticks, setTicks] = useState<Ticks>(NO_TICKS);
  const [reload, setReload] = useState(0);
  /** The picture is this member's own and can be kept in a project. */
  const [brought, setBrought] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const project = projects.find((p) => p.id === id) ?? null;
  // Only the owner can share from a project.
  const canShare = share && project?.role === 'owner';

  useEffect(() => {
    let live = true;
    void memberFetch('/me/projects', SpineProjectList).then((r) => {
      if (!live || !r.ok) return;
      const mine = r.data.data.filter(
        (p) => !p.invite_id && (p.role === 'owner' || p.role === 'editor'),
      );
      setProjects(mine);
      setId((startWith ? mine.find((p) => p.id === startWith) : mine[0])?.id ?? '');
    });
    return () => {
      live = false;
    };
  }, [startWith]);

  // The picture that came along: its own project when it has one, and its tick.
  const bring = share && concepts ? conceptId : null;
  useEffect(() => {
    if (!bring || projects.length === 0) return;
    let live = true;
    void selectionsClient.target(bring).then((r) => {
      if (!live || !r.ok) return;
      setBrought(true);
      const at = projects.find((p) => p.id === r.data.project?.id && p.role === 'owner');
      if (at) setId(at.id);
      setTicks((t) => ({ ...t, concepts: [bring] }));
    });
    return () => {
      live = false;
    };
  }, [bring, projects]);

  useEffect(() => {
    if (!canShare) return;
    let live = true;
    void loadOptions(id, concepts).then((options) => {
      if (live) setLoaded({ id, options });
    });
    return () => {
      live = false;
    };
  }, [canShare, id, concepts, reload]);

  const options = canShare && loaded?.id === id ? loaded.options : null;
  useEffect(() => {
    onChange(id ? projectBody(id, update, options, ticks) : NO_PROJECT);
  }, [id, update, options, ticks, onChange]);

  const boardCards = useBoardCards(!!options?.boards.length);

  if (projects.length === 0) return null;
  const unsaved =
    brought && bring && project && options && !options.concepts.some((c) => c.id === bring)
      ? project
      : null;
  const save = async (to: SpineProject) => {
    setSaving(true);
    setSaveFailed(false);
    const r = await selectionsClient.choose(to.id, {
      redesign_version_id: bring!,
      role: 'concept',
    });
    setSaving(false);
    if (!r.ok) return setSaveFailed(true);
    setTicks((t) => ({ ...t, concepts: [bring!] }));
    setReload((n) => n + 1);
  };
  const toggle = (key: 'boards' | 'plans' | 'concepts', item: string) =>
    setTicks((t) => ({
      ...t,
      [key]: t[key].includes(item) ? t[key].filter((x) => x !== item) : [...t[key], item],
    }));
  const group = <K extends 'boards' | 'plans' | 'concepts'>(
    key: K,
    label: string,
    max: number,
    picture: (x: ShareOptions[K][number]) => ReactNode,
  ) =>
    options?.[key].map((x: ShareOptions[K][number]) => (
      <Tick
        key={x.id}
        picture={picture(x)}
        label={`${label}: ${x.title}`}
        checked={ticks[key].includes(x.id)}
        disabled={ticks[key].length >= max && !ticks[key].includes(x.id)}
        onChange={() => toggle(key, x.id)}
      />
    ));
  const nothing =
    options &&
    !options.brief &&
    options.boards.length + options.plans.length + options.concepts.length === 0;
  return (
    <section
      aria-label={CONSULT_COPY.project}
      style={{ display: 'grid', gap: 'var(--tv-space-12)' }}
      data-testid="consult-project"
    >
      <label className={styles.field}>
        <span>{CONSULT_COPY.project}</span>
        <select
          className={styles.select}
          value={id}
          onChange={(e) => {
            setId(e.target.value);
            setUpdate(false);
            setTicks(NO_TICKS);
          }}
        >
          <option value="">{CONSULT_COPY.noProject}</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <span className={styles.caption}>
          {canShare ? CONSULT_COPY.projectHintShare : CONSULT_COPY.projectHint}
        </span>
      </label>
      {project ? (
        <Tick
          label={CONSULT_COPY.updateProject}
          hint={CONSULT_COPY.updateProjectHint(project.name)}
          checked={update}
          onChange={() => setUpdate(!update)}
        />
      ) : null}
      {canShare ? (
        <fieldset
          style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: 'var(--tv-space-8)' }}
        >
          <legend style={{ padding: 0 }}>{CONSULT_COPY.share}</legend>
          {loaded?.id !== id ? <p className={styles.muted}>{CONSULT_COPY.loading}</p> : null}
          {loaded?.id === id && !loaded.options ? (
            <p className={styles.muted}>{CONSULT_COPY.shareFailed}</p>
          ) : null}
          {options?.brief ? (
            <Tick
              label={CONSULT_COPY.shareBrief}
              checked={ticks.brief}
              onChange={() => setTicks((t) => ({ ...t, brief: !t.brief }))}
            />
          ) : null}
          {group('boards', 'Board', ENQUIRY_SHARE_MAX_BOARDS, (b) => (
            <BoardPreview card={boardCards?.get(b.id)} />
          ))}
          {group('plans', 'Plan', ENQUIRY_SHARE_MAX_PLANS, (p) => (
            <PlanPreview id={p.id} version={p.version} />
          ))}
          {group('concepts', 'Tatva AI concept', CONSULTATION_CONCEPTS_MAX, (c) => (
            <ConceptPreview src={c.picture} />
          ))}
          {unsaved ? (
            <div data-testid="consult-save-concept">
              <p className={styles.caption}>{ASK_CONCEPT_COPY.unsaved(unsaved.name)}</p>
              <button
                type="button"
                className={styles.btn}
                disabled={saving}
                onClick={() => void save(unsaved)}
              >
                {saving ? ASK_CONCEPT_COPY.saving : ASK_CONCEPT_COPY.save(unsaved.name)}
              </button>
              {saveFailed ? (
                <p role="alert" className={styles.error}>
                  {ASK_CONCEPT_COPY.failed}
                </p>
              ) : null}
            </div>
          ) : null}
          {nothing ? <p className={styles.muted}>{CONSULT_COPY.nothingToShare}</p> : null}
        </fieldset>
      ) : null}
    </section>
  );
}

function Tick({
  label,
  hint,
  checked,
  disabled = false,
  picture,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  /** A small picture of the thing; the label already names it. */
  picture?: ReactNode;
  onChange: () => void;
}) {
  return (
    <div>
      <label
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--tv-space-8)',
          minHeight: 'var(--tv-space-48)',
        }}
      >
        <input
          type="checkbox"
          style={{ accentColor: 'var(--tv-action-primary-bg)' }}
          checked={checked}
          disabled={disabled}
          onChange={onChange}
        />
        {picture}
        <span>{label}</span>
      </label>
      {hint ? <p className={styles.caption}>{hint}</p> : null}
    </div>
  );
}
