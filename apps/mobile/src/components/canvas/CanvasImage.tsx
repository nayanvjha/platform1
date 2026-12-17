import { scene, type CropInsets } from '@tatva/core';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, View, type DimensionValue } from 'react-native';
import { API_BASE_URL } from '@/lib/config';
import { sessionStore } from '@/lib/session/store';
import { color } from '@/theme';
import { Text } from '../Text';

/**
 * G-17: a picture on a canvas, through the canvas file route (`GET /canvas/documents/{id}/files/
 * {fileId}`), which any member of the canvas may read and which re-checks licences on every read.
 * On screen it loads the display rung; off screen the thumbnail. A gone picture shows a neutral tile.
 */
/** About half a minute in all, which is longer than the check takes. */
const RETRIES = 6;
const RETRY_MS = 4000;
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
  from = 'documents',
  look,
}: {
  docId: string;
  fileId: string;
  onScreen: boolean;
  label: string;
  /** SMC-06: a template's pictures come through its own route, with its own licence check. */
  from?: 'documents' | 'templates';
  /** SMC-04: the element's props, for its crop, flip and opacity. */
  look?: Record<string, unknown>;
}) {
  const [token, setToken] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  // A photo just added is still being checked by the server, so a miss is asked for again first.
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const t = setTimeout(() => {
      setWaiting(false);
      setTries((n) => n + 1);
    }, RETRY_MS);
    return () => clearTimeout(t);
  }, [waiting]);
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
  if (waiting)
    return (
      <View style={styles.gone} accessibilityLabel={`${label}, loading`}>
        <ActivityIndicator color={color.textSecondary} />
      </View>
    );
  return (
    <Image
      key={tries}
      source={
        token
          ? // A list, even of one: Android's Image sends the headers of a list only (RN 0.86).
            [
              {
                uri: `${API_BASE_URL}/canvas/${from}/${encodeURIComponent(docId)}/files/${encodeURIComponent(fileId)}?variant=${onScreen ? 'display' : 'thumb'}`,
                headers: { Authorization: `Bearer ${token}` },
              },
            ]
          : undefined
      }
      style={[
        look ? window(look) : StyleSheet.absoluteFill,
        { opacity: scene.opacityOf(look ?? {}) },
      ]}
      // A crop is in shares of the whole picture, so the picture fills its box exactly.
      resizeMode={look && scene.cropOf(look) ? 'stretch' : 'cover'}
      accessibilityLabel={label}
      onError={() => (tries < RETRIES ? setWaiting(true) : setFailed(true))}
    />
  );
}

const styles = StyleSheet.create({
  gone: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
});
