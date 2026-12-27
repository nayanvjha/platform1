import {
  AI_PICTURE_LEVEL,
  displayNameProblem,
  PUBLICATION_CONCEPT_STATEMENT_VERSION,
  PUBLICATION_DISPLAY_NAME_MAX,
  PUBLICATION_TITLE_MAX,
  type Publication,
  type RedesignVersion,
} from '@tatva/contracts';
import { IdempotencyKeys, shortPersonName } from '@tatva/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useAuth } from '@/lib/auth';
import {
  livePublicationFor,
  publicationsApi,
  publishProblemOf,
  type PublishProblem,
} from '@/lib/publications';
import { versionsApi } from '@/lib/redesign';
import { color, space } from '@/theme';
import { OutputLevelBadge } from '../ai/OutputLevelBadge';
import { PrivateImage } from '../ai/PrivateImage';
import { Button } from '../Button';
import { Checkbox } from '../Choice';
import { useToast } from '../Overlays';
import { PushedScreen } from '../PushedScreen';
import { ErrorState, Skeleton, useOffline } from '../States';
import { Text } from '../Text';
import { TextField } from '../TextField';
import { LivePublication, PublishProblemBanner } from './LivePublication';
import { PUBLISH_CONCEPT as C } from './publish-copy';

/**
 * PT-08 FR-1 and FR-5 (SCR-17): publish one of the member's own Tatva AI pictures into the "Made with
 * Tatva AI" collection. The title starts empty: the design's own name was private until now, so it is
 * never put forward for everyone to read. The label cannot be taken off. The server checks the
 * picture again; the switches stay off in production (CQ-05, CQ-07).
 */
export function PublishConceptScreen({ id, projectId }: { id: string; projectId: string }) {
  const offline = useOffline();
  const toast = useToast();
  const { state } = useAuth();
  const me = state.kind === 'signed_in' ? state.me : null;
  const keys = useRef(new IdempotencyKeys());
  const [attempt, setAttempt] = useState(0);
  const [version, setVersion] = useState<RedesignVersion | null>(null);
  const [live, setLive] = useState<Publication | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [title, setTitle] = useState('');
  const [name, setName] = useState<string>(() => (me ? (shortPersonName(me.name) ?? '') : ''));
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<PublishProblem | null>(null);

  const load = useCallback(() => {
    Promise.all([versionsApi.list(projectId), publicationsApi.myConcepts()]).then(
      ([versions, mine]) => {
        const v = versions.items.find((x) => x.id === id && x.made_with_ai);
        if (!v) return setLoadError(new Error('not a concept'));
        setVersion(v);
        setLive(livePublicationFor(mine.data, id));
      },
      (err: unknown) => setLoadError(err),
    );
  }, [id, projectId]);
  useEffect(load, [load]);

  const nameProblem = name.trim() !== '' && displayNameProblem(name) !== null;
  const reason = offline
    ? C.reason_offline
    : title.trim() === ''
      ? C.reason_title
      : !accepted
        ? C.reason_statement
        : name.trim() === '' || nameProblem
          ? C.reason_name
          : null;
  // A changed choice is a new request: a new key, so a kept retry key never meets another body.
  const changed = () => setAttempt((n) => n + 1);

  const publish = () => {
    if (reason || busy) return;
    setBusy(true);
    setProblem(null);
    const key = keys.current.keyFor(`publish:${id}:${attempt}`);
    publicationsApi
      .publish(
        {
          kind: 'ai_concept',
          version_id: id,
          title: title.trim(),
          statement_version: PUBLICATION_CONCEPT_STATEMENT_VERSION,
          statement_accepted: true,
          display_name: name.trim(),
        },
        key,
      )
      .then(
        (pub) => {
          setLive(pub);
          changed();
          toast(C.published);
        },
        (err: unknown) => {
          const p = publishProblemOf(err);
          if (p.kind === 'already') load();
          // A refusal is final for these words; a lost connection keeps its key for the retry.
          if (p.kind !== 'failed' && p.kind !== 'offline') changed();
          setProblem(p);
        },
      )
      .finally(() => setBusy(false));
  };

  if (loadError) {
    return (
      <PushedScreen title={C.title}>
        <ErrorState
          title={C.load_failed}
          message={C.retry_message}
          error={loadError}
          onRetry={() => {
            setLoadError(null);
            load();
          }}
          variant="page"
        />
      </PushedScreen>
    );
  }
  if (!version) {
    return (
      <PushedScreen title={C.title}>
        <View accessibilityLabel={C.title} style={styles.gap}>
          <Skeleton />
          <Skeleton />
          <Skeleton />
        </View>
      </PushedScreen>
    );
  }

  const banner = problem ? <PublishProblemBanner problem={problem} copy={C} /> : null;
  if (live) {
    return (
      <LivePublication
        live={live}
        copy={C}
        banner={banner}
        onWithdrawn={() => {
          setLive(null);
          setAccepted(false);
        }}
        onProblem={setProblem}
      />
    );
  }

  return (
    <PushedScreen
      title={C.title}
      banner={banner}
      footer={
        <Button
          label={C.publish}
          icon="upload"
          loading={busy}
          loadingLabel={C.publishing}
          disabled={reason !== null}
          reason={reason ?? undefined}
          onPress={publish}
          testID="publish-submit"
        />
      }
    >
      <View style={styles.gap}>
        <PrivateImage fileId={version.file_id} style={styles.picture} label={C.label} />
        <Text variant="label" testID="publish-concept-label">
          {C.label}
        </Text>
        <OutputLevelBadge level={1} reason={AI_PICTURE_LEVEL.output_level_reason} />
        <Text tone="secondary">{C.intro}</Text>
        <TextField
          label={C.title_label}
          helper={C.title_helper}
          value={title}
          onChangeText={(t) => {
            changed();
            setTitle(t);
          }}
          maxLength={PUBLICATION_TITLE_MAX}
          error={problem?.kind === 'title' ? C.title_problem : null}
          autoCapitalize="sentences"
          autoComplete="off"
        />
        <View style={styles.statement}>
          <Text variant="label" accessibilityRole="header">
            {C.statement_heading}
          </Text>
          <Checkbox
            label={C.statement_tick}
            description={C.statement}
            checked={accepted}
            onChange={(next) => {
              changed();
              setAccepted(next);
            }}
          />
        </View>
        <TextField
          label={C.name_label}
          helper={C.name_helper}
          value={name}
          onChangeText={(t) => {
            changed();
            setName(t);
          }}
          maxLength={PUBLICATION_DISPLAY_NAME_MAX}
          error={nameProblem || problem?.kind === 'name' ? C.name_problem : null}
          autoCapitalize="words"
          autoComplete="off"
        />
        <Text tone="secondary">{C.visibility}</Text>
      </View>
    </PushedScreen>
  );
}

const styles = StyleSheet.create({
  gap: { gap: space[12] },
  picture: { width: '100%', aspectRatio: 4 / 3 },
  statement: {
    gap: space[8],
    paddingTop: space[12],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.borderSubtle,
  },
});
