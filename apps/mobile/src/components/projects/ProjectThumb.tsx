import { Icon } from '@tatva/icons/native';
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
  const [failed, setFailed] = useState(false);
  return (
    <View style={styles.thumb}>
      {hasCover && token && !failed ? (
        <Image
          // A list, even of one: Android's Image sends the headers of a list only (RN 0.86).
          source={[
            {
              uri: `${API_BASE_URL}/home-projects/${encodeURIComponent(id)}/cover/image?variant=thumb`,
              headers: { Authorization: `Bearer ${token}` },
            },
          ]}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
          accessibilityIgnoresInvertColors
          onError={() => setFailed(true)}
          testID="project-cover"
        />
      ) : (
        <Icon name="project" size={size.iconMd} color={color.textSecondary} />
      )}
    </View>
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
