import { Icon } from '@tatva/icons/native';
import type { IconName } from '@tatva/icons';
import { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { API_BASE_URL } from '@/lib/config';
import { sessionStore } from '@/lib/session/store';
import { color, radius, size } from '@/theme';

/** The member's key, for a picture only they may read; null until it is read. */
export function useToken(): string | null {
  const [token, setToken] = useState<string | null>(null);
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
  return token;
}

/** A row's small picture: the picture, or its icon where there is none or it does not load. */
export function RowThumb({
  uri,
  headers,
  icon,
  testID,
}: {
  uri: string | null;
  headers?: Record<string, string>;
  icon: IconName;
  testID?: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <View style={styles.thumb}>
      {uri && failed !== uri ? (
        <Image
          // A list, even of one: Android's Image sends the headers of a list only (RN 0.86).
          source={[{ uri, ...(headers ? { headers } : {}) }]}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
          accessibilityIgnoresInvertColors
          onError={() => setFailed(uri)}
          testID={testID}
        />
      ) : (
        <Icon name={icon} size={size.iconMd} color={color.textSecondary} />
      )}
    </View>
  );
}

/** 015, 023: a project's cover, small; the project icon where there is none or it does not load. */
export function ProjectThumb({
  id,
  hasCover,
  token,
}: {
  id: string;
  hasCover: boolean;
  token: string | null;
}) {
  return (
    <RowThumb
      uri={
        hasCover && token
          ? `${API_BASE_URL}/home-projects/${encodeURIComponent(id)}/cover/image?variant=thumb`
          : null
      }
      headers={token ? { Authorization: `Bearer ${token}` } : undefined}
      icon="project"
      testID="project-cover"
    />
  );
}

const styles = StyleSheet.create({
  thumb: {
    width: 48,
    height: 48,
    borderRadius: radius.tile,
    backgroundColor: color.bgSunken,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
