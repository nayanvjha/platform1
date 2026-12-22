import { EnquiryLook, type EnquiryLookInput, type PublicImage } from '@tatva/contracts';
import { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { api } from '@/lib/api';
import { featureOn, useFeatures } from '@/lib/features';
import { ideasApi } from '@/lib/ideas';
import { radius, space } from '@/theme';
import { Button } from '../Button';
import { Text } from '../Text';

/** INT-03 FR-6: the look card, on the enquiry before it is sent and on the conversation after. */
function Card({
  image,
  styles: names,
  credit,
  onRemove,
}: {
  image: PublicImage | null;
  styles: string[];
  credit: string | null;
  onRemove?: () => void;
}) {
  return (
    <View style={css.card} testID="look-card">
      {image ? (
        <Image source={{ uri: image.url }} style={css.image} accessibilityLabel={image.alt} />
      ) : null}
      <View style={css.text}>
        <Text variant="label">The look</Text>
        {names.length ? (
          <Text variant="small" tone="secondary">
            {names.join(', ')}
          </Text>
        ) : null}
        {credit ? (
          <Text variant="caption" tone="tertiary" numberOfLines={2}>
            {credit}
          </Text>
        ) : null}
        {onRemove ? (
          <Button
            label="Remove"
            variant="tertiary"
            size="sm"
            fullWidth={false}
            accessibilityLabel="Remove the look from this message"
            onPress={onRemove}
          />
        ) : null}
      </View>
    </View>
  );
}

/** Before Send: exactly what will go, with a way to take it off. */
export function LookAttachment({
  look,
  onRemove,
}: {
  look: EnquiryLookInput;
  onRemove: () => void;
}) {
  const [shown, setShown] = useState<{
    image: PublicImage | null;
    styles: string[];
    credit: string | null;
  }>({ image: null, styles: [], credit: null });
  const imageId = look.portfolio_image_id;
  const ids = (look.style_ids ?? []).join(',');
  useEffect(() => {
    let live = true;
    void (async () => {
      const [idea, list] = await Promise.all([
        imageId ? ideasApi.detail(imageId).catch(() => null) : null,
        ids ? ideasApi.styles().catch(() => null) : null,
      ]);
      if (!live) return;
      setShown({
        image: idea?.image
          ? {
              file_id: idea.image.file_id,
              url: idea.image.w400 ?? idea.image.display,
              width: idea.image.width,
              height: idea.image.height,
              alt: idea.image.alt,
            }
          : null,
        styles: ids.split(',').flatMap((id) => list?.data.find((s) => s.id === id)?.name ?? []),
        credit: idea ? `Photo: ${idea.professional.display_name}, ${idea.project_title}` : null,
      });
    })();
    return () => {
      live = false;
    };
  }, [imageId, ids]);
  return <Card {...shown} onRemove={onRemove} />;
}

/** On the conversation, for both sides. Nothing when none was sent or the switch is off. */
export function ConversationLook({ conversationId }: { conversationId: string }) {
  const on = featureOn(useFeatures(), 'mvx_look_search');
  const [look, setLook] = useState<EnquiryLook | null>(null);
  useEffect(() => {
    if (!on) return;
    let live = true;
    void (async () => {
      try {
        const read = await api.request(
          `/conversations/${encodeURIComponent(conversationId)}/look`,
          { schema: EnquiryLook },
        );
        if (live) setLook(read);
      } catch {
        // None sent (404) or unreadable: the thread stands without it.
      }
    })();
    return () => {
      live = false;
    };
  }, [on, conversationId]);
  return on && look ? <Card {...look} /> : null;
}

const css = StyleSheet.create({
  card: { flexDirection: 'row', gap: space[12], padding: space[12] },
  image: { width: 72, height: 72, borderRadius: radius.img },
  text: { flex: 1, gap: space[4] },
});
