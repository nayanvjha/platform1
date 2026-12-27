import type { BoardCard, PlanScene } from '@tatva/contracts';
import { planBounds, planLevel } from '@tatva/design';
import { Icon, type IconName } from '@tatva/icons/native';
import { type ReactNode, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { coverOf } from '@/lib/boards';
import { sharePreviews, type ShareOptions } from '@/lib/enquiry-share';
import { color, radius, size, space } from '@/theme';
import { PrivateImage } from '../ai/PrivateImage';
import { CoverArt } from '../canvas/BoardCard';
import { PlanThumb } from '../plans/PlanThumb';

/** HZ-09 FR-3: the small picture beside a tick. The tick names it, so it is only looked at. */
function Frame({
  icon,
  testID,
  children,
}: {
  icon: IconName;
  testID: string;
  children?: ReactNode;
}) {
  return (
    <View style={styles.frame} testID={testID}>
      {children ?? <Icon name={icon} size={size.iconMd} color={color.textTertiary} />}
    </View>
  );
}

/** The person's boards, read once for the sheet when the project has any to show. */
export function useBoardCards(wanted: boolean): Map<string, BoardCard> | null {
  const [boards, setBoards] = useState<Map<string, BoardCard> | null>(null);
  useEffect(() => {
    if (!wanted) return undefined;
    let live = true;
    sharePreviews.boards().then(
      (b) => live && setBoards(b),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [wanted]);
  return boards;
}

export function BoardPreview({ id, card }: { id: string; card: BoardCard | undefined }) {
  return (
    <Frame icon="dashboard" testID={`preview-board-${id}`}>
      {card ? (
        <CoverArt
          cover={coverOf(card)}
          thumbs={card.thumbs.map((t) => t.url)}
          swatches={card.cover_swatches.map((s) => s.hex)}
          name={card.name}
          itemCount={card.item_count}
          compact
        />
      ) : undefined}
    </Frame>
  );
}

const PAD_MM = 400;

/** The lowest floor of the saved version, whole inside the frame. */
export function PlanPreview({ plan }: { plan: ShareOptions['plans'][number] }) {
  const [scene, setScene] = useState<PlanScene | null>(null);
  useEffect(() => {
    let live = true;
    sharePreviews.plan(plan.id, plan.version).then(
      (s) => live && setScene(s),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [plan.id, plan.version]);
  let drawing: ReactNode;
  if (scene?.walls.length) {
    const b = planBounds(scene, PAD_MM);
    const tall = (b.maxX - b.minX) / (b.maxY - b.minY);
    drawing = (
      <PlanThumb
        plan={scene}
        levelId={planLevel(scene).id}
        width={space[56] * Math.min(1, tall)}
        label={plan.title}
      />
    );
  }
  return (
    <Frame icon="plan-view" testID={`preview-plan-${plan.id}`}>
      {drawing}
    </Frame>
  );
}

export function ConceptPreview({
  projectId,
  concept,
}: {
  projectId: string;
  concept: ShareOptions['concepts'][number];
}) {
  return (
    <Frame icon="image" testID={`preview-concept-${concept.id}`}>
      {concept.picture ? (
        <PrivateImage
          fileId={concept.picture.fileId}
          variant="thumb"
          via={`/home-projects/${projectId}/assets/${concept.picture.assetId}/link`}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
          label={concept.title}
          spokenByParent
        />
      ) : undefined}
    </Frame>
  );
}

const styles = StyleSheet.create({
  frame: {
    width: space[56],
    height: space[56],
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: radius.tile,
    backgroundColor: color.bgSunken,
  },
});
