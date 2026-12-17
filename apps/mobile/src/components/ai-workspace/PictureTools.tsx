import type { AiCapability, AiImageRun } from '@tatva/contracts';
import { uuidV4 } from '@tatva/core';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { featureOn, useFeatures, type Features } from '@/lib/features';
import { workspaceApi, type PictureTool } from '@/lib/workspace';
import { space } from '@/theme';
import { ideaRunHref } from './IdeaEntry';
import { refusalOf } from './workspace-model';
import { WsButton, WsText } from './ws-kit';

/**
 * The three finishing tools on a picture the member already has, the same routes the web's Studio
 * tools call: a wider frame (Tatva AI fills the new sides), a fixed light and sharpness adjustment,
 * and a fixed enlargement. Each makes a new picture on its own page; the first one is never changed.
 * A tool shows only while its own switch is on.
 */
const TOOLS: readonly {
  id: PictureTool;
  flag: 'image_outpaint' | 'image_enhance' | 'image_upscale';
  label: string;
}[] = [
  { id: 'outpaint', flag: 'image_outpaint', label: 'Make it wider' },
  { id: 'enhance', flag: 'image_enhance', label: 'Adjust light' },
  { id: 'upscale', flag: 'image_upscale', label: 'Enlarge' },
];

const NOTE = {
  outpaint: 'Make it wider uses Tatva AI to draw the new sides.',
  rest: 'Adjust light and Enlarge do not use Tatva AI and add no detail.',
} as const;

export const toolsOn = (features: Features) => TOOLS.filter((x) => featureOn(features, x.flag));

/** What a tool's own result page says, or null when the run is not one of the tools. */
export function toolWords(capability: AiCapability | undefined) {
  if (capability === 'image_outpaint')
    return {
      title: 'Wider picture',
      working: 'Tatva AI is drawing the new sides. This screen checks every few seconds.',
    };
  if (capability === 'image_enhance')
    return { title: 'Adjusted picture', working: 'Adjusting the light in your picture.' };
  if (capability === 'image_upscale')
    return { title: 'Enlarged picture', working: 'Enlarging your picture.' };
  return null;
}

/** How a finished picture was made, in the server's own label. */
export function madeLine(run: AiImageRun): string {
  if (run.labels.includes('enlarged_no_detail')) return 'Enlarged, no detail added';
  if (run.labels.includes('adjusted_no_ai')) return 'Adjusted, no Tatva AI';
  return 'Made with Tatva AI';
}

export function PictureTools({
  pictureId,
  disabled,
  withConsent,
}: {
  /** An output of one of the member's runs, or one of their redesign versions. */
  pictureId: string;
  disabled: boolean;
  withConsent: (run: () => void) => void;
}) {
  const tools = toolsOn(useFeatures());
  const [busy, setBusy] = useState<PictureTool | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const press = useRef(uuidV4());
  if (tools.length === 0) return null;

  const start = async (tool: PictureTool) => {
    setBusy(tool);
    setProblem(null);
    const r = await workspaceApi.startPictureTool(tool, pictureId, press.current);
    setBusy(null);
    if (!r.ok) return setProblem(refusalOf(r).text);
    press.current = uuidV4();
    router.push(ideaRunHref(r.data.run_id));
  };

  return (
    <View style={s.wrap} accessibilityLabel="Picture tools" testID="ws-picture-tools">
      <View style={s.row}>
        {tools.map((x) => (
          <WsButton
            key={x.id}
            small
            variant="secondary"
            label={x.label}
            busy={busy === x.id}
            disabled={disabled || busy !== null}
            testID={`ws-tool-${x.id}`}
            onPress={() => withConsent(() => void start(x.id))}
          />
        ))}
      </View>
      <WsText variant="caption" tone="secondary" live={problem !== null} testID="ws-tool-line">
        {problem ??
          [
            tools.some((x) => x.id === 'outpaint') ? NOTE.outpaint : null,
            tools.some((x) => x.id !== 'outpaint') ? NOTE.rest : null,
          ]
            .filter(Boolean)
            .join(' ')}
      </WsText>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: space[8] },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space[8] },
});
