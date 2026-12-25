import type { ProfileCompleteness } from '@tatva/contracts';
import { Icon } from '@tatva/icons/native';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Bone, Bones } from '@/components/pro/parts';
import { professionalOnly } from '@/components/pro/professionalOnly';
import { ProScreen } from '@/components/pro/ProScreen';
import { Banner, ErrorState, useOffline } from '@/components/States';
import { Text } from '@/components/Text';
import { ApiError } from '@/lib/api';
import { useFeatures } from '@/lib/features';
import {
  CHECKLIST,
  completenessOn,
  fetchCompleteness,
  jumpHref,
  statusLine,
} from '@/lib/pro-completeness';
import { OwnsOfflineNotice } from '@/lib/screen-offline';
import { color, radius, size, space } from '@/theme';

/**
 * HZ-02 SCR-61: the profile checklist. A status line in words ("Hidden from clients, 2 things
 * missing" or "Visible to clients"), the seven published items each with a tick or an Add button
 * that opens the field to fix, the published rule, and "Preview as client". The list re-reads on
 * return from a fix, keeping its place. Behind `mvx_pro_completeness`; the server answers 404 while
 * it is off, which this screen shows as not available.
 */
// TODO(UX-03): replace the local states with the shared states kit once it lands.
function ProfileChecklist() {
  const on = completenessOn(useFeatures());
  const offline = useOffline();
  const [data, setData] = useState<ProfileCompleteness | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [gone, setGone] = useState(false);
  const reading = useRef(false);

  const load = useCallback(() => {
    if (!on || reading.current) return;
    reading.current = true;
    fetchCompleteness()
      .then((c) => {
        setData(c);
        setFailed(null);
        setGone(false);
      })
      .catch((e: unknown) => {
        if (e instanceof ApiError && e.status === 404) setGone(true);
        else setFailed(e);
      })
      .finally(() => {
        reading.current = false;
      });
  }, [on]);
  // Re-read on every return from a fix: the item that was fixed leaves the list in place.
  useFocusEffect(load);

  const missing = new Map((data?.missing ?? []).map((m) => [m.code, m]));
  const status = data ? statusLine(data) : null;

  return (
    <ProScreen
      appBarTitle="Profile checklist"
      footer={
        data && on ? (
          <Button
            label="Preview as client"
            variant="secondary"
            onPress={() => router.push('/pro/preview-as-client')}
          />
        ) : undefined
      }
    >
      {!on || gone ? (
        <ErrorState
          variant="page"
          title="Not available yet"
          message="The profile checklist is not switched on for your account."
        />
      ) : failed && !data ? (
        <ErrorState
          variant="page"
          title="Couldn't load your checklist"
          message={offline ? 'You are offline. Connect and try again.' : 'Try again in a moment.'}
          error={failed}
          onRetry={offline ? undefined : load}
          action={offline ? <OwnsOfflineNotice /> : undefined}
        />
      ) : !data || !status ? (
        <Bones label="Loading your checklist">
          <Bone width="70%" height={space[24]} />
          {CHECKLIST.map((c) => (
            <Bone key={c.code} height={size.target} />
          ))}
        </Bones>
      ) : (
        <View style={styles.column}>
          <View accessible accessibilityRole="header" accessibilityLiveRegion="polite">
            <Text variant="title2">{status.title}</Text>
            {status.message ? (
              <Text variant="body" tone="secondary">
                {status.message}
              </Text>
            ) : null}
          </View>
          {offline ? (
            <Banner tone="info" title="You are offline. Fixes open once you reconnect." />
          ) : null}
          <View style={styles.list}>
            {CHECKLIST.map(({ code, done }) => {
              const item = missing.get(code);
              if (!item) {
                return (
                  <View
                    key={code}
                    style={styles.row}
                    accessible
                    accessibilityLabel={`${done}, done`}
                  >
                    <Icon name="check" size={size.iconMd} color={color.successText} />
                    <Text variant="body" style={styles.flex}>
                      {done}
                    </Text>
                    <Text variant="caption" tone="secondary">
                      Done
                    </Text>
                  </View>
                );
              }
              return (
                <Pressable
                  hitSlop={space[2]}
                  key={code}
                  accessibilityRole="button"
                  accessibilityLabel={`${item.label}. Missing. ${item.reason} Add`}
                  disabled={offline}
                  onPress={() => router.push(jumpHref(item.jump_to))}
                  style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                >
                  <Icon name="add" size={size.iconMd} color={color.textSecondary} />
                  <View style={styles.flex}>
                    <Text variant="body">{item.label}</Text>
                    <Text variant="caption" tone="secondary">
                      {item.reason}
                    </Text>
                  </View>
                  <Text variant="body" tone={offline ? 'tertiary' : 'link'}>
                    Add
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text variant="small" tone="secondary">
            {data.rule}
          </Text>
        </View>
      )}
    </ProScreen>
  );
}

const styles = StyleSheet.create({
  column: { gap: space[16], paddingVertical: space[16] },
  list: {
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.borderSubtle,
    backgroundColor: color.surfaceCard,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[12],
    minHeight: size.target,
    paddingHorizontal: space[16],
    paddingVertical: space[12],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.borderSubtle,
  },
  pressed: { backgroundColor: color.surfaceSelected },
  flex: { flex: 1 },
});

export default professionalOnly('Profile checklist', completenessOn, ProfileChecklist);
