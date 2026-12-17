import { AdminCanvasTemplateFull, AdminStyleList } from '@tatva/contracts';
import { ROOM_LABEL, scene } from '@tatva/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/admin/PageHeader';
import { CATEGORY_LABEL } from '@/components/canvas/templates/template-model';
import { adminGet } from '@/lib/admin-api';
import { shortDate } from '@/lib/admin-list';
import { requireStaff, signInAgain } from '@/lib/admin-session';
import {
  PROBLEM_LINE,
  STATUS_LABEL,
  TEMPLATE_COPY,
  TEMPLATES_PATH,
} from '@/lib/template-admin-model';
import { TemplateActions } from '../TemplateActions';
import { TemplateAdminPreview } from '../TemplateAdminPreview';
import styles from '../templates.module.css';

export const metadata: Metadata = { title: 'Board template' };

/** SMC-02 (ADM-35): one template, what stops it being published, and every page of it. */
export default async function TemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireStaff();
  const { id } = await params;
  const [res, list] = await Promise.all([
    adminGet(`/canvas/templates/${encodeURIComponent(id)}`, AdminCanvasTemplateFull),
    adminGet('/taxonomy/styles', AdminStyleList),
  ]);
  if (!res.ok && res.status === 401) await signInAgain(res.ended ?? null);
  if (!res.ok && res.status === 404) notFound();
  if (!res.ok) return <p role="alert">We couldn&apos;t load this template. Reload to try again.</p>;
  const t = res.data.template;
  return (
    <>
      <PageHeader
        eyebrow="Platform / Studio / Board templates"
        title={t.title}
        description={<Link href={TEMPLATES_PATH}>Back to board templates</Link>}
      />
      <div className={styles.page}>
        {t.problems.length ? (
          <section role="note" aria-label="To fix before publishing">
            <p>To fix before it can be published. Change the canvas, then copy it again.</p>
            <ul className={styles.problems}>
              {t.problems.map((p) => (
                <li key={p}>{PROBLEM_LINE[p]}</li>
              ))}
            </ul>
          </section>
        ) : null}
        {me.role === 'support' ? (
          <p>{TEMPLATE_COPY.support}</p>
        ) : (
          <TemplateActions
            template={t}
            options={list.ok ? list.data.data.filter((s) => s.status === 'active') : []}
          />
        )}
        <dl className={styles.facts}>
          {[
            [
              'Status',
              t.published_at
                ? `${STATUS_LABEL[t.status]} on ${shortDate(t.published_at)}`
                : STATUS_LABEL[t.status],
            ],
            ['Kind', CATEGORY_LABEL[t.category]],
            ['Styles', t.styles.map((s) => s.name).join(', ') || 'None'],
            ['Rooms', t.room_types.map((r) => ROOM_LABEL[r]).join(', ') || 'Any'],
            ['Page size', t.page ? scene.pageWords(t.page) : 'Not set'],
            ['Places to fill', String(t.slot_count)],
          ].map(([k, v]) => (
            <div key={k} style={{ display: 'contents' }}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <TemplateAdminPreview full={res.data} />
      </div>
    </>
  );
}
