import {
  AI_PICTURE_LEVEL,
  SEND_TO_PEOPLE_COPY,
  SENT_DESIGN_COPY,
  aiConceptLabelLine,
  type RedesignFromPerson,
  type ReceivedRedesign,
} from '@tatva/contracts';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { ApiError, NetworkError } from '@/lib/api';
import { redesignShareApi } from '@/lib/redesign';
import { color, radius, space } from '@/theme';
import { EmptyState } from '../EmptyState';
import { PushedScreen } from '../PushedScreen';
import { ErrorState, Skeleton } from '../States';
import { Text } from '../Text';
import { HonestyLabel } from '../states/StateKit';
import { BeforeAfter, type BeforeAfterLabels } from './BeforeAfter';
import { OutputLevelBadge } from './OutputLevelBadge';
import { RECEIVED, VERSIONS } from './redesign-copy';

type Design = ReceivedRedesign | RedesignFromPerson;
type Load =
  | { status: 'loading' }
  | { status: 'failed'; offline: boolean }
  | { status: 'gone' }
  | { status: 'ready'; design: Design };

/** The photo is the sender's, not the reader's (a homeowner's or a family member's). */
const THEIRS: BeforeAfterLabels = {
  before: 'Their photo',
  after: VERSIONS.afterTag,
  divider: VERSIONS.divider,
  showBefore: VERSIONS.showBefore,
  showAfter: VERSIONS.showAfter,
};

/** Read again this long before the picture links end, so the screen never shows a broken picture. */
const REFRESH_EARLY_MS = 30_000;

/**
 * AI-12 FR-4 and FR-5: one room design somebody sent, in a conversation or to a person on the home
 * project. Who it is from, the picture with its before photo, the label with the picture's date, the
 * style's name and the note. View only: never the settings, the references or the other versions. A send
 * that was stopped, or that is not for this person, says it is no longer shared and shows nothing.
 */
export function ReceivedDesignScreen({
  shareId,
  conversationId,
}: {
  shareId: string;
  /** The thread it was sent in; absent for a send to a person on the home project. */
  conversationId?: string;
}) {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    const read: Promise<Design> = conversationId
      ? redesignShareApi.received(conversationId, shareId)
      : redesignShareApi.sentToMe(shareId);
    read.then(
      (design) => live && setLoad({ status: 'ready', design }),
      (e: unknown) =>
        live &&
        setLoad(
          e instanceof ApiError && e.status === 404
            ? { status: 'gone' }
            : { status: 'failed', offline: e instanceof NetworkError },
        ),
    );
    return () => {
      live = false;
    };
  }, [conversationId, shareId, attempt]);

  const ends = load.status === 'ready' ? load.design.urls_expire_at : null;
  useEffect(() => {
    if (!ends) return;
    // A timer longer than 24 days fires at once, so a far date waits a day at a time.
    const wait = Math.min(
      Math.max(Date.parse(ends) - Date.now() - REFRESH_EARLY_MS, 5_000),
      24 * 60 * 60_000,
    );
    const timer = setTimeout(() => setAttempt((n) => n + 1), wait);
    return () => clearTimeout(timer);
  }, [ends]);

  const back = () =>
    router.canGoBack() ? router.back() : router.replace(conversationId ? '/messages' : '/home');

  return (
    <PushedScreen title={RECEIVED.title} onBack={back}>
      {load.status === 'loading' ? (
        <View testID="received-design-loading">
          <Skeleton preset="image" />
          <Skeleton lines={3} />
        </View>
      ) : load.status === 'gone' ? (
        <EmptyState
          icon="status-unavailable"
          title={SENT_DESIGN_COPY.stopped}
          body={RECEIVED.askAgain}
        />
      ) : load.status === 'failed' ? (
        <ErrorState
          title={RECEIVED.failed}
          message={load.offline ? RECEIVED.offline : RECEIVED.tryAgain}
          onRetry={() => {
            setLoad({ status: 'loading' });
            setAttempt((n) => n + 1);
          }}
        />
      ) : (
        <Ready design={load.design} />
      )}
    </PushedScreen>
  );
}

function Ready({ design: d }: { design: Design }) {
  const person = 'from_first_name' in d;
  const name = (person ? d.from_first_name : d.homeowner_first_name) ?? SENT_DESIGN_COPY.someone;
  const picture = `${d.project_title}, ${SENT_DESIGN_COPY.version(d.version_number)}`;
  return (
    <View style={s.body} testID="received-design">
      <Text variant="title2" accessibilityRole="header">
        {SENT_DESIGN_COPY.from(name, d.made_with_ai)}
      </Text>
      <Text variant="body" tone="secondary">
        {picture}
      </Text>
      {d.before_url ? (
        <BeforeAfter
          sample={{ before: { uri: d.before_url }, after: { uri: d.image_url } }}
          afterLabel={picture}
          labels={THEIRS}
          captioned
        />
      ) : (
        <Image
          source={{ uri: d.image_url }}
          style={s.image}
          resizeMode="contain"
          accessibilityRole="image"
          accessibilityLabel={picture}
        />
      )}
      {d.made_with_ai ? (
        <OutputLevelBadge
          level={d.output_level ?? 1}
          reason={d.output_level_reason ?? AI_PICTURE_LEVEL.output_level_reason}
        />
      ) : null}
      {d.made_with_ai ? (
        <HonestyLabel
          kind="ai_concept"
          line={aiConceptLabelLine(d.created_at)}
          testID="received-design-label"
        />
      ) : null}
      {d.style ? <Text variant="body">{RECEIVED.style(d.style)}</Text> : null}
      {person && d.note ? (
        <View style={s.note}>
          <Text variant="label">{SEND_TO_PEOPLE_COPY.noteFrom(name)}</Text>
          <Text variant="body">{d.note}</Text>
        </View>
      ) : null}
      <Text variant="caption" tone="secondary">
        {RECEIVED.viewOnly}
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  body: { gap: space[16] },
  image: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderRadius: radius.card,
    backgroundColor: color.bgSunken,
  },
  note: { gap: space[4] },
});
