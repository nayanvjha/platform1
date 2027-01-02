/*
 * AI-07 (`mvx_ai_references`) on the phone: the reading of a reference as one line the member can
 * change, the pictures from a moodboard or an idea on the look step, and "Based on" under a result.
 * A press here sends one request; nothing is read or made by opening a screen.
 */

import {
  REFERENCE_COPY as COPY,
  basedOnReferences,
  canEditReferenceWords,
  freeReferenceRole,
  referenceLine,
  type CollectionItemDetail,
  type IdeaDetail,
  type WorkspaceProject,
  type WorkspaceReference,
} from '@tatva/contracts';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { PrivateImage } from '@/components/ai/PrivateImage';
import { designHref, loadItem } from '@/lib/collections';
import { t as words } from '@/lib/t';
import { workspaceApi, type WsResult } from '@/lib/workspace';
import { radius, size, space, typography } from '@/theme';
import { workspaceColor as c } from '@/theme/workspace';
import { ReferenceSection } from './ReferenceSlots';
import { t, type WsKey } from './workspace-copy';
import { referenceErrorLine } from './workspace-model';
import { WsButton, WsNote, WsText } from './ws-kit';

const roleName = (r: WorkspaceReference['role']) => t(`ws.refs.role_${r}` as WsKey);

export function ReferenceWords({
  reference: ref,
  busy,
  onSave,
}: {
  reference: WorkspaceReference;
  busy: boolean;
  onSave: (words: string[]) => Promise<boolean>;
}) {
  const [text, setText] = useState<string | null>(null);
  if (!ref.analysis) return null;
  const line = referenceLine(ref.role, ref.analysis);
  if (text !== null)
    return (
      <View style={s.edit} testID={`ws-ref-edit-${ref.id}`}>
        <TextInput
          value={text}
          onChangeText={setText}
          accessibilityLabel={`${COPY.edit}. ${COPY.editHelp}`}
          multiline
          maxLength={200}
          style={s.input}
          testID={`ws-ref-input-${ref.id}`}
        />
        <WsText variant="caption" tone="secondary">
          {COPY.editHelp}
        </WsText>
        <WsButton
          label={COPY.save}
          small
          disabled={busy || text.trim() === ''}
          onPress={() => {
            const words = text
              .split(',')
              .map((w) => w.trim().slice(0, 60))
              .filter((w) => w !== '')
              .slice(0, 8);
            if (words.length > 0) void onSave(words).then((ok) => ok && setText(null));
          }}
          testID={`ws-ref-save-${ref.id}`}
        />
        <WsButton label={COPY.cancel} variant="tertiary" small onPress={() => setText(null)} />
      </View>
    );
  return (
    <>
      {line ? (
        <WsText variant="caption" tone="secondary" testID={`ws-ref-line-${ref.id}`}>
          {`${COPY.taking}: ${line}`}
        </WsText>
      ) : null}
      {canEditReferenceWords(ref.role) ? (
        <WsButton
          label={COPY.edit}
          variant="tertiary"
          small
          disabled={busy}
          onPress={() => setText(line)}
          testID={`ws-ref-words-edit-${ref.id}`}
        />
      ) : null}
    </>
  );
}

type Sections = Parameters<typeof ReferenceSection>[0];

/** A Design Library picture, read once; null until read, or when it is no longer shown. */
function useLibraryPicture(itemId: string | null): CollectionItemDetail | null {
  const [picture, setPicture] = useState<CollectionItemDetail | null>(null);
  useEffect(() => {
    if (!itemId) return;
    let live = true;
    loadItem(itemId).then(
      (r) => {
        if (live) setPicture(r);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [itemId]);
  return picture?.item.id === itemId ? picture : null;
}

/** On the photo step: the library picture is kept for the Look step; the room's photo comes first. */
export function LibraryFirst({ itemId }: { itemId: string | null }) {
  const picture = useLibraryPicture(itemId);
  if (!picture?.ai_reference) return null;
  return (
    <WsNote
      title={words('ai.library.from', { title: picture.item.title })}
      body={words('ai.library.photo_first')}
      testID="designer-library"
    />
  );
}

/** The References block of the look step: the slots, and the pictures of where the member came from. */
export function LookReferences({
  project,
  idea,
  libraryId = null,
  moodboardId,
  addMoodboardReferences,
  ...rest
}: Omit<Sections, 'project' | 'addReference' | 'references07'> & {
  project: WorkspaceProject;
  idea: IdeaDetail | null;
  libraryId?: string | null;
  moodboardId: string | null;
  addReference: (
    body:
      | Parameters<Sections['addReference']>[0]
      | {
          source: { kind: 'idea' | 'collection_item'; id: string };
          role: WorkspaceReference['role'];
        },
  ) => Promise<WsResult<WorkspaceProject>>;
  addMoodboardReferences: (documentId: string) => Promise<WsResult<WorkspaceProject>>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const pressing = useRef(false);
  const ideaId = idea?.id ?? null;
  const library = useLibraryPicture(libraryId);
  useEffect(() => {
    if (!ideaId) return;
    let live = true;
    void workspaceApi.ideaReferenceRights(ideaId).then((r) => {
      if (live && r.ok) setAllowed(r.data.allowed);
    });
    return () => {
      live = false;
    };
  }, [ideaId]);
  if (project.references_state === 'off') return null;
  const max = project.limits.max_references;
  const full = project.references.length >= max;
  const off = busy || rest.offline || full || project.references_state !== 'on';
  const go = (run: () => Promise<WsResult<WorkspaceProject>>) =>
    rest.withConsent(() => {
      if (pressing.current) return;
      pressing.current = true;
      setBusy(true);
      setError(null);
      void run().then((r) => {
        pressing.current = false;
        setBusy(false);
        if (!r.ok) setError(referenceErrorLine(r, max));
      });
    });
  const usedIdea = project.references.some((r) => r.source?.id === ideaId);
  const usedLibrary = project.references.some((r) => r.source?.id === libraryId);
  const usedBoard = project.references.some((r) => r.source?.document_id === moodboardId);
  return (
    <View style={s.block} testID="look-references">
      {moodboardId && !usedBoard ? (
        <WsNote
          title={COPY.fromMoodboard}
          body={COPY.moodboardHelp}
          testID="look-from-moodboard"
          action={
            <WsButton
              label={COPY.addMoodboard}
              small
              busy={busy}
              disabled={off}
              onPress={() => go(() => addMoodboardReferences(moodboardId))}
              testID="look-moodboard-add"
            />
          }
        />
      ) : null}
      {ideaId && !usedIdea && allowed === false ? (
        <WsNote title={COPY.rights} testID="look-idea-refused" />
      ) : null}
      {ideaId && !usedIdea && allowed ? (
        <WsButton
          label={COPY.useLook}
          variant="secondary"
          busy={busy}
          disabled={off}
          onPress={() =>
            go(() =>
              rest.addReference({
                source: { kind: 'idea', id: ideaId },
                role: freeReferenceRole(project.references.map((r) => r.role)) ?? 'style',
              }),
            )
          }
          testID="look-idea-add"
        />
      ) : null}
      {library && !usedLibrary ? (
        <WsNote
          title={words('ai.library.from', { title: library.item.title })}
          body={[
            library.item.credit,
            library.ai_reference ? words('ai.library.help') : words('ai.library.refused'),
          ]
            .filter(Boolean)
            .join('. ')}
          testID="look-from-library"
          action={
            library.ai_reference ? (
              <WsButton
                label={words('ai.library.add')}
                small
                busy={busy}
                disabled={off}
                onPress={() =>
                  go(() =>
                    rest.addReference({
                      source: { kind: 'collection_item', id: library.item.id },
                      role: freeReferenceRole(project.references.map((r) => r.role)) ?? 'style',
                    }),
                  )
                }
                testID="look-library-add"
              />
            ) : undefined
          }
        />
      ) : null}
      {error ? (
        <WsText variant="small" tone="danger" live testID="look-references-error">
          {error}
        </WsText>
      ) : null}
      <ReferenceSection project={project} references07 {...rest} />
    </View>
  );
}

/** FR-8: up to three small pictures the design was based on; one opens where it came from. */
export function BasedOn({
  project,
  run,
}: {
  project: Pick<WorkspaceProject, 'references'>;
  run: { created_at: string } | null;
}) {
  const refs = basedOnReferences(project.references, run).slice(0, 3);
  if (refs.length === 0) return null;
  return (
    <View style={s.block} testID="ws-based-on">
      <WsText variant="label" header>
        {COPY.basedOn}
      </WsText>
      <View style={s.row}>
        {refs.map((r) => {
          const name = roleName(r.role);
          const picture = (
            <>
              <PrivateImage
                fileId={r.file_id}
                variant="thumb"
                style={s.thumb}
                spokenByParent
                label={name}
              />
              <WsText variant="caption">{name}</WsText>
            </>
          );
          const source = r.source;
          const open =
            source?.kind === 'idea'
              ? () => router.push(`/ideas/${source.id}`)
              : source?.kind === 'collection_item'
                ? () => router.push(designHref(source.id))
                : source?.document_id
                  ? () => router.push(`/canvas/${source.document_id!}`)
                  : null;
          return open ? (
            <Pressable
              key={r.id}
              accessibilityRole="link"
              accessibilityLabel={COPY.openSource(name)}
              onPress={open}
              style={s.item}
              testID={`ws-based-on-${r.id}`}
            >
              {picture}
            </Pressable>
          ) : (
            <View key={r.id} accessible accessibilityLabel={name} style={s.item}>
              {picture}
            </View>
          );
        })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  block: { gap: space[12] },
  edit: { gap: space[4] },
  input: {
    ...typography.small,
    minHeight: size.touch,
    padding: space[8],
    borderWidth: size.hairline,
    borderColor: c.borderControl,
    borderRadius: radius.ctl,
    color: c.textPrimary,
    backgroundColor: c.surfaceCard,
  },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[12] },
  item: { minWidth: size.touch, minHeight: size.touch, gap: space[4], alignItems: 'center' },
  thumb: { width: space[80], height: space[80], borderRadius: radius.tile },
});
