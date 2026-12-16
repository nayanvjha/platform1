import { scene, type CropInsets } from '@tatva/core';
import { useEffect, useState } from 'react';
import { Image, StyleSheet, View, type DimensionValue } from 'react-native';
import { API_BASE_URL } from '@/lib/config';
import { sessionStore } from '@/lib/session/store';
import { Text } from '../Text';

/**
 * G-17: a picture on a canvas, through the canvas file route (`GET /canvas/documents/{id}/files/
 * {fileId}`), which any member of the canvas may read and which re-checks licences on every read.
 * On screen it loads the display rung; off screen the thumbnail. A gone picture shows a neutral tile.
 */
const pct = (n: number) => `${n * 100}%` as DimensionValue;

/** SMC-04: the whole picture laid behind the element's box so that only the crop's window shows. */
function window(look: Record<string, unknown>) {
  const flip = scene.flipOf(look);
  const stored = scene.cropOf(look);
  const turn =
    flip.x || flip.y
      ? { transform: [{ scaleX: flip.x ? -1 : 1 }, { scaleY: flip.y ? -1 : 1 }] }
      : null;
  if (!stored) return [StyleSheet.absoluteFill, turn];
  const c: CropInsets = scene.mirrorInsets(stored, flip);
  const w = 1 - c.l - c.r;
  const h = 1 - c.t - c.b;
  return [
    {
      position: 'absolute' as const,
      left: pct(-c.l / w),
      top: pct(-c.t / h),
      width: pct(1 / w),
      height: pct(1 / h),
    },
    turn,
  ];
}

export function CanvasImage({
  docId,
  fileId,
  onScreen,
  label,
  look,
}: {
  docId: string;
  fileId: string;
  onScreen: boolean;
  label: string;
  /** SMC-04: the element's props, for its crop, flip and opacity. */
  look?: Record<string, unknown>;
}) {
  const [token, setToken] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void sessionStore
      .get()
      .then((t) => live && setToken(t))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  if (failed)
    return (
      <View style={styles.gone} accessibilityLabel={`${label}, image no longer available`}>
        <Text variant="caption" tone="secondary">
          Image no longer available
        </Text>
      </View>
    );
  return (
    <Image
      source={
        token
          ? {
              uri: `${API_BASE_URL}/canvas/documents/${encodeURIComponent(docId)}/files/${encodeURIComponent(fileId)}?variant=${onScreen ? 'display' : 'thumb'}`,
              headers: { Authorization: `Bearer ${token}` },
            }
          : undefined
      }
      style={[
        look ? window(look) : StyleSheet.absoluteFill,
        { opacity: scene.opacityOf(look ?? {}) },
      ]}
      // A crop is in shares of the whole picture, so the picture fills its box exactly.
      resizeMode={look && scene.cropOf(look) ? 'stretch' : 'cover'}
      accessibilityLabel={label}
      onError={() => setFailed(true)}
    />
  );
}

const styles = StyleSheet.create({
  gone: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
});
