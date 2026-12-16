'use client';

import {
  AdminCanvasTemplate,
  CANVAS_TEMPLATE_CATEGORIES,
  type CanvasTemplateCategory,
  type RoomType,
} from '@tatva/contracts';
import { ROOM_LABEL } from '@tatva/core';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { ReasonDialog, type ReasonLevel } from '@/components/admin/ReasonDialog';
import { CATEGORY_LABEL } from '@/components/canvas/templates/template-model';
import { Button } from '@/components/ui/Button';
import { CheckboxField, Field, SelectField } from '@/components/ui/Field';
import { useOnline } from '@/components/ui/useOnline';
import { adminSend, OFFLINE_LINE } from '@/lib/admin-client';
import {
  aboutOf,
  canvasIdFrom,
  changed,
  TEMPLATE_COPY,
  templateError,
  templatePath,
  type About,
} from '@/lib/template-admin-model';
import styles from './templates.module.css';

export interface StyleOption {
  slug: string;
  name: string;
}

/** A button that opens the reason dialog and sends one write. */
function Write({
  label,
  saving,
  title,
  body,
  level,
  variant = 'secondary',
  ready = true,
  send,
  onOpen,
  children,
}: {
  label: string;
  saving: string;
  title: string;
  body: string;
  level: ReasonLevel;
  variant?: 'primary' | 'secondary';
  ready?: boolean;
  send: (reason: string) => Promise<void>;
  onOpen?: () => void;
  children?: ReactNode;
}) {
  const online = useOnline();
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirm = async (reason: string) => {
    setSubmitting(true);
    setError(null);
    try {
      await send(reason);
      setOpen(false);
    } catch (err) {
      setError(templateError(err));
    } finally {
      setSubmitting(false);
    }
  };
  return (
    <>
      <Button
        variant={variant}
        onClick={() => {
          setError(null);
          onOpen?.();
          setOpen(true);
        }}
      >
        {label}
      </Button>
      <ReasonDialog
        open={open}
        title={title}
        body={body}
        confirmLabel={label}
        confirmLoadingLabel={saving}
        level={level}
        submitting={submitting}
        error={online ? error : OFFLINE_LINE}
        confirmDisabled={!online || !ready}
        onConfirm={(reason) => void confirm(reason)}
        onClose={() => setOpen(false)}
      >
        {children}
      </ReasonDialog>
    </>
  );
}

function Choices<T extends string>({
  legend,
  options,
  value,
  onChange,
}: {
  legend: string;
  options: readonly (readonly [T, string])[];
  value: readonly T[];
  onChange: (v: T[]) => void;
}) {
  return (
    <fieldset className={styles.choices}>
      <legend>{legend}</legend>
      <div>
        {options.map(([key, name]) => (
          <CheckboxField
            key={key}
            label={name}
            checked={value.includes(key)}
            onChange={(e) =>
              onChange(e.target.checked ? [...value, key] : value.filter((x) => x !== key))
            }
          />
        ))}
      </div>
    </fieldset>
  );
}

function AboutFields({
  about,
  set,
  options,
}: {
  about: About;
  set: (a: About) => void;
  options: StyleOption[];
}) {
  return (
    <>
      <Field
        label="Name"
        value={about.title}
        maxLength={120}
        onChange={(e) => set({ ...about, title: e.target.value })}
      />
      <SelectField
        label="Kind"
        value={about.category}
        onChange={(e) => set({ ...about, category: e.target.value as CanvasTemplateCategory })}
      >
        {CANVAS_TEMPLATE_CATEGORIES.map((c) => (
          <option key={c} value={c}>
            {CATEGORY_LABEL[c]}
          </option>
        ))}
      </SelectField>
      <Choices
        legend="Styles"
        options={options.map((s) => [s.slug, s.name] as const)}
        value={about.style_slugs}
        onChange={(style_slugs) => set({ ...about, style_slugs })}
      />
      <Choices
        legend="Rooms"
        options={Object.entries(ROOM_LABEL) as [RoomType, string][]}
        value={about.room_types}
        onChange={(room_types) => set({ ...about, room_types })}
      />
    </>
  );
}

const EMPTY: About = { title: '', category: 'living', style_slugs: [], room_types: [] };

/** A frozen copy of one of the author account's canvases, by its address. */
export function CopyCanvas({ options }: { options: StyleOption[] }) {
  const router = useRouter();
  const [from, setFrom] = useState('');
  const [about, setAbout] = useState(EMPTY);
  const document_id = canvasIdFrom(from);
  return (
    <Write
      label={TEMPLATE_COPY.copy}
      saving="Copying"
      title={TEMPLATE_COPY.copy}
      body={TEMPLATE_COPY.copyBody}
      level="R"
      variant="primary"
      ready={document_id !== null && about.title.trim() !== ''}
      onOpen={() => {
        setFrom('');
        setAbout(EMPTY);
      }}
      send={async (reason) => {
        const made = await adminSend(
          'POST',
          '/canvas/templates/import',
          { document_id, ...about, title: about.title.trim() },
          AdminCanvasTemplate,
          reason,
        );
        router.push(templatePath(made.id));
      }}
    >
      <div className={styles.form}>
        <Field
          label="Canvas address"
          helper="Open the canvas and copy its address from the browser."
          value={from}
          error={
            from.trim() && !document_id ? 'That is not the address of a Tatva canvas.' : undefined
          }
          onChange={(e) => setFrom(e.target.value)}
        />
        <AboutFields about={about} set={setAbout} options={options} />
      </div>
    </Write>
  );
}

export function TemplateActions({
  template,
  options,
}: {
  template: AdminCanvasTemplate;
  options: StyleOption[];
}) {
  const router = useRouter();
  const before = aboutOf(template);
  const [about, setAbout] = useState(before);
  const patch = changed(before, about);
  const live = template.status === 'published';
  const move = (action: 'publish' | 'unpublish') => async (reason: string) => {
    await adminSend(
      'POST',
      `/canvas/templates/${template.id}/${action}`,
      {},
      AdminCanvasTemplate,
      reason,
    );
    router.refresh();
  };
  return (
    <div className={styles.actions}>
      {live ? (
        <Write
          label={TEMPLATE_COPY.unpublish}
          saving="Taking down"
          title={`Take down ${template.title}`}
          body={TEMPLATE_COPY.unpublishBody}
          level="C2"
          send={move('unpublish')}
        />
      ) : template.problems.length ? null : (
        <Write
          label="Publish"
          saving="Publishing"
          title={`Publish ${template.title}`}
          body={TEMPLATE_COPY.publishBody}
          level="C1"
          variant="primary"
          send={move('publish')}
        />
      )}
      <Write
        label="Edit details"
        saving="Saving"
        title="Edit details"
        body="How members find this template. What is on the page does not change."
        level="R"
        ready={patch !== null && about.title.trim() !== ''}
        onOpen={() => setAbout(before)}
        send={async (reason) => {
          await adminSend(
            'PATCH',
            `/canvas/templates/${template.id}`,
            patch,
            AdminCanvasTemplate,
            reason,
          );
          router.refresh();
        }}
      >
        <div className={styles.form}>
          <AboutFields about={about} set={setAbout} options={options} />
        </div>
      </Write>
    </div>
  );
}
