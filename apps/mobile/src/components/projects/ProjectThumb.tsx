import { Icon } from '@tatva/icons/native';
import type { IconName } from '@tatva/icons';
import { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { API_BASE_URL } from '@/lib/config';
import { useFailedPhoto } from '@/lib/failed-photo';
import { sessionStore } from '@/lib/session/store';
import { color, radius, size, space } from '@/theme';
import { Text } from '../Text';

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
  const [failed, setFailed] = useFailedPhoto<string | null>(null);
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

/**
 * A row's square photo in the Projects list. With no cover, or one that does not load, the first
 * letter of the project's name stands in: it is not a picture and does not pretend to be one.
 */
export function ProjectPhoto({
  id,
  name,
  hasCover,
  token,
}: {
  id: string;
  name: string;
  hasCover: boolean;
  token: string | null;
}) {
  const [failed, setFailed] = useFailedPhoto<boolean>(false);
  return (
    <View style={styles.photo}>
      {hasCover && token && !failed ? (
        <Image
          source={[
            {
              uri: `${API_BASE_URL}/home-projects/${encodeURIComponent(id)}/cover/image?variant=thumb`,
              headers: { Authorization: `Bearer ${token}` },
            },
          ]}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
          accessible={false}
          accessibilityIgnoresInvertColors
          onError={() => setFailed(true)}
          testID="project-photo"
        />
      ) : (
        <Text
          variant="title1"
          tone="secondary"
          accessible={false}
          importantForAccessibility="no"
          testID="project-letter"
        >
          {Array.from(name.trim())[0]?.toUpperCase() ?? ''}
        </Text>
      )}
    </View>
  );
}

/**
 * The project's cover across the page (prototype 10, founder approved 21 Dec 2026, 05c): the
 * place, not a folder. Nothing is drawn while there is no cover or it does not load.
 */
export function ProjectCover({
  id,
  hasCover,
  token,
}: {
  id: string;
  hasCover: boolean;
  token: string | null;
}) {
  const [failed, setFailed] = useFailedPhoto<boolean>(false);
  if (!hasCover || !token || failed) return null;
  return (
    <View style={styles.cover}>
      <Image
        source={[
          {
            uri: `${API_BASE_URL}/home-projects/${encodeURIComponent(id)}/cover/image?variant=display`,
            headers: { Authorization: `Bearer ${token}` },
          },
        ]}
        style={StyleSheet.absoluteFill}
        resizeMode="cover"
        accessibilityIgnoresInvertColors
        accessible={false}
        onError={() => setFailed(true)}
        testID="project-cover-wide"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  // Wide, inside the page's column, with the photo corners (05c).
  cover: {
    width: '100%',
    aspectRatio: 1 / 0.62,
    borderRadius: radius.img,
    backgroundColor: color.bgSunken,
    overflow: 'hidden',
  },
  photo: {
    width: space[64],
    height: space[64],
    borderRadius: radius.img,
    backgroundColor: color.bgSunken,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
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
