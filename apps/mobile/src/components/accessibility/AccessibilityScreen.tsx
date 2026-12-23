import {
  ACCESSIBILITY_COPY as C,
  type AccessibilityPrefs,
  type ContrastChoice,
  type MotionChoice,
} from '@tatva/contracts';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { chooseAccessibility, syncAccessibility } from '@/lib/accessibility';
import { useKeptAccessibility } from '@/lib/accessibility-store';
import { useAuth } from '@/lib/auth';
import { color, size, space } from '@/theme';
import { Button } from '../Button';
import { Radio, Switch } from '../Choice';
import { PushedScreen } from '../PushedScreen';
import { ErrorState, Skeleton } from '../States';
import { Text } from '../Text';

/**
 * S-26 Accessibility settings on the phone (SMC-29), beside Notification preferences. Every choice
 * applies to the whole app at once and is then saved to the account; if the save fails it stays on
 * this phone, the screen says so, and it is sent again later. Screen reader support is not a
 * setting (it is always on), so it is a status row and never a switch.
 */
export function AccessibilityScreen() {
  const { state } = useAuth();
  const userId = state.kind === 'signed_in' ? state.me.id : null;
  const kept = useKeptAccessibility();
  const prefs = kept?.prefs ?? null;
  const [failed, setFailed] = useState(false);
  const [status, setStatus] = useState<'idle' | 'saved' | 'failed'>('idle');

  const load = useCallback(() => {
    if (userId === null) return Promise.resolve();
    return syncAccessibility(userId).then(
      () => setFailed(false),
      () => setFailed(true),
    );
  }, [userId]);
  useEffect(() => {
    void load();
  }, [load]);

  if (!prefs || userId === null)
    return (
      <PushedScreen title={C.title}>
        {failed ? (
          <ErrorState title={C.title} message={C.load_failed} onRetry={() => void load()} />
        ) : (
          <Skeleton lines={6} />
        )}
      </PushedScreen>
    );

  const choose = (change: Partial<AccessibilityPrefs>) => {
    setStatus('idle');
    void chooseAccessibility(userId, { ...prefs, ...change }).then((ok) =>
      setStatus(ok ? 'saved' : 'failed'),
    );
  };

  // A choice from an earlier visit that still could not be sent counts as well.
  const notSent = status === 'failed' || (status === 'idle' && failed && kept?.pending === true);

  return (
    <PushedScreen title={C.title}>
      <View style={styles.page}>
        <Text tone="secondary">{C.intro}</Text>
        <Group label={C.text.label}>
          {C.text.options.map((label, step) => (
            <Radio
              key={label}
              label={label}
              selected={prefs.text_step === step}
              onSelect={() => choose({ text_step: step })}
            />
          ))}
        </Group>
        <Group label={C.motion.label}>
          {(Object.entries(C.motion.options) as [MotionChoice, string][]).map(([value, label]) => (
            <Radio
              key={value}
              label={label}
              selected={prefs.motion === value}
              onSelect={() => choose({ motion: value })}
            />
          ))}
        </Group>
        <Group label={C.contrast.label} help={C.contrast.help}>
          {(Object.entries(C.contrast.options) as [ContrastChoice, string][]).map(
            ([value, label]) => (
              <Radio
                key={value}
                label={label}
                selected={prefs.contrast === value}
                onSelect={() => choose({ contrast: value })}
              />
            ),
          )}
        </Group>
        <View>
          <Switch
            label={C.haptics.label}
            value={prefs.haptics}
            onChange={(haptics) => choose({ haptics })}
          />
          <Text variant="small" tone="secondary">
            {C.haptics.help}
          </Text>
        </View>
        <View style={styles.fact} accessible accessibilityLabel={`${C.reader}, ${C.always_on}`}>
          <Text style={styles.grow}>{C.reader}</Text>
          <Text tone="secondary">{C.always_on}</Text>
        </View>
        <View accessibilityLiveRegion="polite" style={styles.status}>
          {status === 'saved' ? <Text tone="secondary">{C.saved}</Text> : null}
          {notSent ? (
            <>
              <Text>{C.save_failed}</Text>
              <Button variant="secondary" label={C.retry} onPress={() => choose({})} />
            </>
          ) : null}
        </View>
      </View>
    </PushedScreen>
  );
}

function Group({ label, help, children }: { label: string; help?: string; children: ReactNode }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label}>
      <View style={styles.head}>
        <Text variant="title2" accessibilityRole="header">
          {label}
        </Text>
        {help ? (
          <Text variant="small" tone="secondary">
            {help}
          </Text>
        ) : null}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { gap: space[32] },
  head: { gap: space[4], paddingBottom: space[8] },
  fact: {
    borderTopWidth: size.hairline,
    borderTopColor: color.borderSubtle,
    borderBottomWidth: size.hairline,
    borderBottomColor: color.borderSubtle,
    minHeight: size.row,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: space[16],
  },
  grow: { flexGrow: 1 },
  status: { gap: space[8], alignItems: 'flex-start' },
});
