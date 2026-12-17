import type { PlanPictureItem } from '@tatva/contracts';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AIConsentSheet } from '@/components/ai/AIConsentSheet';
import { aiFailureLine } from '@/components/ai/copy';
import { PrivateImage } from '@/components/ai/PrivateImage';
import { useWorkspaceAi } from '@/components/ai-workspace/WorkspaceScreens';
import { Button } from '@/components/Button';
import { Text } from '@/components/Text';
import { ApiError, NetworkError } from '@/lib/api';
import {
  makePlanPicture,
  planPicturesApi,
  type PictureStep,
  type TakenView,
} from '@/lib/plan-pictures';
import { UploadFailed } from '@/lib/upload';
import { color, radius, space } from '@/theme';

/** The words of "Picture from this view", the same as the website's. */
export const PICTURE_COPY = {
  button: 'Picture from this view',
  taking: 'Taking the view.',
  sending: 'Sending the view.',
  making: 'Tatva AI is making a visual idea from this view. This can take a minute.',
  done: 'Your Tatva AI visual idea is ready. It is an idea, not the plan: sizes and positions come from the plan.',
  title: 'Pictures made from this plan',
  label: 'Tatva AI visual idea',
  loose: 'Loose interpretation',
  stale: 'Made from an older design',
  open: (v: number) => `Tatva AI visual idea, made from version ${v}. Open it`,
  errors: {
    capture: 'The 3D view could not be taken. Try again.',
    upload: 'The view could not be sent. Check the connection and try again.',
    old: 'The plan changed. Open it again, then try once more.',
    disabled: 'Tatva AI pictures are not available right now.',
    consent: 'Turn on Tatva AI processing in your settings first.',
    failed: 'Tatva AI could not make a picture this time. Try again.',
  },
} as const;

/** How long the 3D page has to hand over its view. */
const TAKE_MS = 10_000;

export function pictureProblem(err: unknown): string {
  const e = PICTURE_COPY.errors;
  if (err instanceof UploadFailed || err instanceof NetworkError) return e.upload;
  if (err instanceof ApiError) {
    if (err.code === 'INVALID_STATE' && err.details.reason === 'not_current_version') return e.old;
    if (err.code === 'NOT_FOUND') return e.disabled;
    // Only the plan's owner and editors see the button, so a 403 is the missing permission to send.
    if (err.status === 403) return e.consent;
  }
  return aiFailureLine(err) ?? e.failed;
}

/**
 * Asks the 3D page for its view and hears the answer: `ask` sends the message, `answer` is called
 * with what the page says (null when it could not read the view).
 */
export function useTakenView(ask: () => void) {
  const waiting = useRef<((v: TakenView | null) => void) | null>(null);
  const answer = useCallback((v: TakenView | null) => {
    waiting.current?.(v);
    waiting.current = null;
  }, []);
  const take = () =>
    new Promise<TakenView | null>((resolve) => {
      const t = setTimeout(() => answer(null), TAKE_MS);
      waiting.current = (v) => {
        clearTimeout(t);
        resolve(v);
      };
      ask();
    });
  return { take, answer };
}

/** AHS-P07.1 on the phone: the button, its progress, and the pictures already made. */
export function PlanPictures({
  planId,
  version,
  ready,
  take,
}: {
  planId: string;
  version: number;
  /** The 3D view has drawn, so there is a view to take. */
  ready: boolean;
  take: () => Promise<TakenView | null>;
}) {
  const ai = useWorkspaceAi();
  const [step, setStep] = useState<PictureStep | 'taking' | null>(null);
  const [said, setSaid] = useState<{ bad: boolean; line: string } | null>(null);
  const [items, setItems] = useState<PlanPictureItem[]>([]);
  const live = useRef(true);
  const load = useCallback(
    () =>
      planPicturesApi.list(planId).then(
        (r) => {
          if (live.current) setItems(r.items.filter((i) => i.file_id !== null));
        },
        () => undefined,
      ),
    [planId],
  );
  useEffect(() => {
    live.current = true;
    void load();
    return () => {
      live.current = false;
    };
  }, [load]);

  const make = async () => {
    setSaid(null);
    setStep('taking');
    const view = await take();
    if (!live.current) return;
    if (!view) {
      setStep(null);
      setSaid({ bad: true, line: PICTURE_COPY.errors.capture });
      return;
    }
    try {
      const run = await makePlanPicture(planId, version, view, setStep, () => live.current);
      if (!run) return;
      await load();
      setSaid({ bad: false, line: PICTURE_COPY.done });
    } catch (err) {
      setSaid({ bad: true, line: pictureProblem(err) });
    } finally {
      setStep(null);
    }
  };

  const line = step ? PICTURE_COPY[step] : said?.line;
  return (
    <View style={s.wrap} testID="plan-pictures">
      <Button
        label={PICTURE_COPY.button}
        variant="secondary"
        size="md"
        loading={step !== null}
        disabled={!ready || step !== null}
        onPress={() => ai.withConsent(() => void make())}
        testID="plan-picture-take"
      />
      {line ? (
        <Text
          variant="small"
          tone={said?.bad && !step ? 'danger' : 'secondary'}
          accessibilityLiveRegion="polite"
          testID="plan-picture-line"
        >
          {line}
        </Text>
      ) : null}
      {items.length ? (
        <>
          <Text variant="label">{PICTURE_COPY.title}</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={s.row}
          >
            {items.map((i) => (
              <Pressable
                key={i.run_id}
                accessibilityRole="button"
                accessibilityLabel={PICTURE_COPY.open(i.plan_version)}
                onPress={() => router.push(`/ai/workspace/idea/${i.run_id}?from=plan`)}
                style={s.item}
                testID={`plan-picture-${i.run_id}`}
              >
                <PrivateImage fileId={i.file_id!} style={s.image} label={PICTURE_COPY.label} />
                <Text variant="caption">{PICTURE_COPY.label}</Text>
                {i.staleness !== 'current' || i.drift?.verdict === 'loose' ? (
                  <Text variant="caption" tone="secondary">
                    {i.staleness !== 'current' ? PICTURE_COPY.stale : PICTURE_COPY.loose}
                  </Text>
                ) : null}
              </Pressable>
            ))}
          </ScrollView>
        </>
      ) : null}
      <AIConsentSheet {...ai.sheet} />
    </View>
  );
}

const IMAGE_W = 216;
const s = StyleSheet.create({
  wrap: { gap: space[8] },
  row: { gap: space[12] },
  item: { width: IMAGE_W, gap: space[4] },
  image: {
    width: IMAGE_W,
    height: (IMAGE_W * 2) / 3,
    borderRadius: radius.img,
    backgroundColor: color.bgSunken,
  },
});
