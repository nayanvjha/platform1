import type { FeedWhy, SeeFewerReason, TasteRoom } from '@tatva/contracts';
import { cityName } from '@tatva/core';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { BottomSheet } from '@/components/Overlays';
import { Text } from '@/components/Text';
import { feedWhyApi } from '@/lib/feed-why';
import { space } from '@/theme';
import { FEED_WHY, TASTE_ROOM, styleLabel } from './taste-copy';

/** One reason line, in the phone's own words (AC-6), from the server's code and value. */
export function whyLine(r: FeedWhy['reasons'][number]): string {
  switch (r.code) {
    case 'style':
      return FEED_WHY.becauseStyle(styleLabel(r.value ?? ''));
    case 'room':
      return FEED_WHY.becauseRoom(TASTE_ROOM[r.value as TasteRoom] ?? r.value ?? '');
    case 'followed':
      return FEED_WHY.followed;
    case 'city':
      return FEED_WHY.inCity(cityName(r.value ?? ''));
    case 'different':
      return FEED_WHY.different;
  }
}

/**
 * PT-02 FR-3 and FR-9: "Why am I seeing this" for one tile. Reads the reasons when it opens, reads
 * the first one aloud for TalkBack, links to Your taste and states the rule.
 */
export function WhySheet({ ideaId, onClose }: { ideaId: string | null; onClose: () => void }) {
  const [why, setWhy] = useState<FeedWhy | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!ideaId) return;
    let live = true;
    void feedWhyApi.why(ideaId).then(
      (w) => {
        if (!live) return;
        setWhy(w);
        setFailed(false);
        const first = w.reasons[0];
        if (first) AccessibilityInfo.announceForAccessibility(whyLine(first));
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [ideaId]);
  const shown = why && why.idea_id === ideaId ? why : null;
  return (
    <BottomSheet visible={ideaId !== null} onClose={onClose} title={FEED_WHY.whyTitle}>
      <View style={sheet.body} testID="why-sheet">
        {failed ? (
          <Text variant="body" tone="danger">
            {FEED_WHY.whyFailed}
          </Text>
        ) : !shown ? null : shown.personalised ? (
          shown.reasons.map((r) => (
            <Text key={`${r.code}-${r.value ?? ''}`} variant="body">
              {whyLine(r)}
            </Text>
          ))
        ) : (
          <Text variant="body">{FEED_WHY.notPersonal}</Text>
        )}
        {shown ? (
          <Text variant="small" tone="secondary">
            {shown.personalised ? FEED_WHY.rulePersonal : FEED_WHY.rulePublished}
          </Text>
        ) : null}
        <Button
          label={FEED_WHY.changeTaste}
          variant="secondary"
          onPress={() => {
            onClose();
            router.push('/account/taste');
          }}
        />
      </View>
    </BottomSheet>
  );
}

const REASONS: { reason: SeeFewerReason; label: () => string }[] = [
  { reason: 'not_my_style', label: () => FEED_WHY.notMyStyle },
  { reason: 'wrong_room', label: () => FEED_WHY.wrongRoom },
  { reason: 'too_expensive', label: () => FEED_WHY.tooExpensive },
  { reason: 'already_seen', label: () => FEED_WHY.alreadySeen },
];

/**
 * PT-02 FR-4: one question, up to four answers. The feed screen removes the tile and offers Undo.
 * `unavailable` leaves out an answer the photo cannot take (no style tag, no room), which the
 * server refuses (phone walk, 21 Dec 2026).
 */
export function SeeFewerSheet({
  visible,
  onClose,
  onPick,
  disabled = false,
  unavailable = [],
}: {
  visible: boolean;
  onClose: () => void;
  onPick: (reason: SeeFewerReason) => void;
  disabled?: boolean;
  unavailable?: readonly SeeFewerReason[];
}) {
  return (
    <BottomSheet visible={visible} onClose={onClose} title={FEED_WHY.seeFewerTitle}>
      <View style={sheet.body}>
        {REASONS.filter((r) => !unavailable.includes(r.reason)).map((r) => (
          <Button
            key={r.reason}
            label={r.label()}
            variant="secondary"
            disabled={disabled}
            onPress={() => {
              onClose();
              onPick(r.reason);
            }}
          />
        ))}
      </View>
    </BottomSheet>
  );
}

const sheet = StyleSheet.create({ body: { gap: space[12] } });
