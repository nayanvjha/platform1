'use client';

import { StyleSlug, type CanvasTemplate } from '@tatva/contracts';
import type { scene } from '@tatva/core';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { applyTemplate, createDocument, sendOps } from '../canvas-client';
import { CanvasProjectSelect, useCanvasProjects } from '../CanvasProjectSelect';
import { ProjectContextChip } from '../../member/ProjectContextChip';
import { PageSizeTiles } from './PageSizeTiles';
import { TemplateGallery } from './TemplateGallery';
import { blankPage } from './template-model';
import { useBoards } from './use-boards';
import canvas from '../canvas.module.css';
import { TEMPLATE_COPY as C } from './template-copy';
import styles from './templates.module.css';

/** SMC-02 (S-11): `/canvas/templates`, a new canvas from a template or from a blank page of a size. */
export function TemplatesPage({
  projectContext = false,
  brief = false,
}: {
  projectContext?: boolean;
  /** MB-02 (`mvx_moodboard_brief`): page filter, and a blank page from the chosen room and look. */
  brief?: boolean;
}) {
  const router = useRouter();
  const [current] = useState<string | null>(() =>
    typeof window === 'undefined'
      ? null
      : new URLSearchParams(window.location.search).get('project'),
  );
  const { projects, chosen, setChosen } = useCanvasProjects(current);
  const boards = useBoards();
  const [board, setBoard] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  const use = async (t: CanvasTemplate) => {
    if (!chosen) return C.pickProject;
    const r = await applyTemplate(t.id, { home_project_id: chosen }, crypto.randomUUID());
    if (!r.ok) return r.status === 404 ? C.goneOne : C.notMade;
    router.push(`/canvas/${r.data.id}`);
    return null;
  };
  const blank = async (page: scene.Artboard) => {
    if (!chosen) return setNote(C.pickProject);
    setBusy(true);
    setNote('');
    const r = await createDocument(C.untitledMoodboard, chosen);
    // If only the page fails the member still gets the moodboard, and can set the size there.
    if (r.ok) await sendOps(r.data.id, r.data.version, [blankPage(crypto.randomUUID(), page)]);
    setBusy(false);
    if (!r.ok) return setNote(C.notMade);
    router.push(`/canvas/${r.data.id}`);
  };

  const fromBrief = async (f: scene.TemplateFilter) => {
    if (!chosen) return setNote(C.pickProject);
    if (busy) return;
    setBusy(true);
    setNote('');
    const style = StyleSlug.safeParse(f.style).data;
    const r = await createDocument(C.untitledMoodboard, chosen, {
      ...(f.room ? { room: f.room } : {}),
      ...(style ? { style } : {}),
      ...(f.size ? { page_size: f.size } : {}),
    });
    setBusy(false);
    if (!r.ok) return setNote(C.notMade);
    router.push(`/canvas/${r.data.id}`);
  };

  return (
    <div className={`${canvas.state} ${styles.page}`}>
      <Link href="/canvas" className={canvas.back}>
        {C.back}
      </Link>
      <h1 className="t-title-1">{C.start}</h1>
      <CanvasProjectSelect projects={projects} chosen={chosen} onChange={setChosen} />
      {projectContext ? <ProjectContextChip projectId={chosen} /> : null}
      <section aria-labelledby="from-template">
        <h2 id="from-template" className="t-title-2">
          {C.fromTemplate}
        </h2>
        <TemplateGallery
          boards={boards ?? []}
          board={board}
          onBoard={setBoard}
          use={use}
          onBlank={brief ? (f) => void fromBrief(f) : undefined}
        />
      </section>
      <section aria-labelledby="blank">
        <h2 id="blank" className="t-title-2">
          {C.blank}
        </h2>
        <p className={canvas.muted}>{C.pickSize}</p>
        <PageSizeTiles current={null} disabled={busy} onPick={(p) => void blank(p)} />
        <p role="alert">{note}</p>
      </section>
    </div>
  );
}
