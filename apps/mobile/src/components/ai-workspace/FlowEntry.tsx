/*
 * AHS-P06.6 on the phone: the starts of the guided photo designs, and the phone's note of which run
 * was a first step. Apart from `PhotoFlows` because these use the router and the device cache.
 */

import { WorkspacePhotoFlow } from '@tatva/contracts';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { z } from 'zod';
import { useFeatures } from '@/lib/features';
import { readCache, writeCache } from '@/lib/offline-cache';
import { space } from '@/theme';
import { FLOW_COPY, FLOW_WORDS } from './PhotoFlows';
import { photoToolsOn } from './photo-tools';
import { WsButton, WsText } from './ws-kit';

/**
 * The run that was this design's first step. The server does not name the step on a run, so the
 * phone keeps it (per person, 24 hours): "Continue from this" is still there after leaving the app
 * while the pictures were being made. A wrong or missing answer only hides the bar.
 */
export function useFirstPassRun(projectId: string): [string | null, (runId: string) => void] {
  const key = `ws-first-pass:${projectId}`;
  const [runId, setRunId] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void readCache(key, z.string()).then((r) => {
      if (live && r) setRunId((now) => now ?? r.value);
    });
    return () => {
      live = false;
    };
  }, [key]);
  return [
    runId,
    (id) => {
      setRunId(id);
      writeCache(key, id);
    },
  ];
}

/** The three starts on the workspace home; nothing while the photo tools are not on. */
export function FlowEntry({ disabled }: { disabled: boolean }) {
  if (!photoToolsOn(useFeatures())) return null;
  return (
    <View style={s.wrap} testID="ws-flow-entry">
      <WsText variant="title3" header>
        {FLOW_COPY.title}
      </WsText>
      <WsText variant="body" tone="secondary">
        {FLOW_COPY.body}
      </WsText>
      {WorkspacePhotoFlow.options.map((flow) => (
        <WsButton
          key={flow}
          label={FLOW_WORDS[flow].name}
          hint={FLOW_WORDS[flow].body}
          variant="secondary"
          disabled={disabled}
          testID={`ws-flow-${flow}`}
          onPress={() => router.push({ pathname: '/ai/workspace', params: { new: '1', flow } })}
        />
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: space[8], paddingVertical: space[8] },
});
