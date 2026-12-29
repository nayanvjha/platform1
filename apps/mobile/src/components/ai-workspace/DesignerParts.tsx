/*
 * AI-01: the pieces of the five-step flow that the signed-in flow (`DesignerFlow`) and the signed-out
 * trial (`DesignerGuest`) both draw: the frame with its step bar, the Look step and the summary.
 */

import type { StyleSlug, WorkspaceSettings } from '@tatva/contracts';
import { useState, type ReactNode, useEffect, useRef } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import type { useWorkspaceData } from '@/lib/workspace';
import { OfflineStripRoom } from '../OfflineStripRoom';
import { radius, size, space, typography } from '@/theme';
import { workspaceColor as c } from '@/theme/workspace';
import {
  DESIGNER_COPY as COPY,
  DESIGNER_SENTENCE_MAX,
  DESIGNER_STEPS,
  previousStep,
  stepNumber,
  surprise,
  withSentence,
  type DesignerStep,
} from './designer-model';
import { LookOptions } from './LookOptions';
import { StylePicker } from './StylePicker';
import { SurfacesPanel } from './SurfacesPanel';
import { WsScreen } from './WorkspaceScreens';
import { WsButton, WsText } from './ws-kit';

export function Frame({
  step,
  onBack,
  children,
  footer,
}: {
  step: DesignerStep;
  onBack: () => void;
  children: ReactNode;
  footer: ReactNode;
}) {
  const n = stepNumber(step);
  // Each step opens at its title, wherever the step before was scrolled to.
  const body = useRef<ScrollView>(null);
  useEffect(() => body.current?.scrollTo({ y: 0, animated: false }), [step]);
  return (
    <WsScreen testID={`designer-step-${step}`}>
      <View style={st.header}>
        <WsButton
          label={previousStep(step) ? COPY.back : COPY.close}
          variant="tertiary"
          onPress={onBack}
          testID="designer-back"
        />
        <WsText variant="small" tone="secondary" testID="designer-step-of" live>
          {COPY.stepOf(n)}
        </WsText>
      </View>
      {/* The app's offline strip lies here; without the room it covered the steps and the title. */}
      <OfflineStripRoom />
      {/* The approved prototype's step bar (05c): where you are, in words, never a percentage. */}
      <View style={st.steps} accessible={false} importantForAccessibility="no-hide-descendants">
        {DESIGNER_STEPS.map((k, i) => (
          <View key={k} style={st.stepItem}>
            <View style={[st.stepBar, i < n && st.stepBarOn]} />
            <WsText variant="caption" tone={i + 1 === n ? 'primary' : 'tertiary'}>
              {COPY.stepNames[k]}
            </WsText>
          </View>
        ))}
      </View>
      <ScrollView ref={body} contentContainerStyle={st.body} keyboardShouldPersistTaps="handled">
        <WsText variant="title1" header>
          {COPY.titles[step]}
        </WsText>
        <WsText variant="body" tone="secondary">
          {COPY.bodies[step]}
        </WsText>
        {children}
      </ScrollView>
      <View style={st.footer}>{footer}</View>
    </WsScreen>
  );
}

export function LookStep({
  draft,
  styleLoad,
  tested,
  surfaces = false,
  options,
  onChange,
  disabled,
}: {
  tested?: readonly StyleSlug[];
  /** AI-06 (`mvx_ai_surfaces`): walls, floor, palette and light under the sentence. */
  surfaces?: boolean;
  /** AI-03 (`mvx_ai_looks`): what the mood, budget feel and Vastu rows need; absent while off. */
  options?: Pick<Parameters<typeof LookOptions>[0], 'band' | 'vastu' | 'facing'> | undefined;
  draft: WorkspaceSettings;
  styleLoad: ReturnType<typeof useWorkspaceData>['styleLoad'];
  onChange: (next: WorkspaceSettings) => void;
  disabled: boolean;
}) {
  const [text, setText] = useState(draft.prompt ?? '');
  const auto = !draft.style_id;
  return (
    <View style={st.stack}>
      <WsButton
        label={COPY.surprise}
        hint={COPY.surpriseBody}
        // 05c: one ink action per step (Next); the Auto card already shows the choice.
        variant="secondary"
        accessibilityLabel={auto ? `${COPY.surprise}, selected` : COPY.surprise}
        disabled={disabled}
        testID="designer-surprise"
        onPress={() => onChange(surprise(draft))}
      />
      <StylePicker
        styleLoad={styleLoad}
        value={draft.style_id ?? null}
        onChange={(id) => onChange({ ...draft, style_id: id })}
        disabled={disabled}
        readingDone={false}
        {...(tested ? { tested } : {})}
      />
      <WsText variant="label">{COPY.sentenceLabel}</WsText>
      <TextInput
        testID="designer-sentence"
        accessibilityLabel={COPY.sentenceLabel}
        placeholder={COPY.sentenceHint}
        placeholderTextColor={c.textTertiary}
        value={text}
        maxLength={DESIGNER_SENTENCE_MAX}
        editable={!disabled}
        onChangeText={(v) => {
          // Saved as it is typed (the save is debounced), so Next never loses the words.
          setText(v);
          onChange(withSentence(draft, v));
        }}
        style={st.input}
      />
      <WsText variant="caption" tone="secondary">
        {`${text.length} of ${DESIGNER_SENTENCE_MAX}`}
      </WsText>
      {options ? (
        <LookOptions draft={draft} onChange={onChange} disabled={disabled} {...options} />
      ) : null}
      {surfaces ? (
        <SurfacesPanel draft={draft} onChange={onChange} disabled={disabled} palette={!options} />
      ) : null}
    </View>
  );
}

export function Summary({ rows }: { rows: readonly { label: string; value: string }[] }) {
  return (
    <View style={st.stack} testID="designer-summary">
      <WsText variant="label">{COPY.assumedTitle}</WsText>
      {rows.map((r) => (
        <View key={r.label} style={st.row} accessible accessibilityLabel={`${r.label}: ${r.value}`}>
          <WsText variant="small" tone="secondary">
            {r.label}
          </WsText>
          <WsText variant="body">{r.value}</WsText>
        </View>
      ))}
      <WsText variant="small" testID="designer-label">
        {COPY.label}
      </WsText>
      <WsText variant="caption" tone="secondary">
        {COPY.planNote}
      </WsText>
    </View>
  );
}

export const st = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space[12],
    minHeight: size.appBar,
  },
  steps: {
    flexDirection: 'row',
    gap: space[8],
    paddingHorizontal: size.gutter,
    paddingBottom: space[8],
  },
  stepItem: { flex: 1, gap: space[4] },
  stepBar: { height: space[2], backgroundColor: c.borderSubtle },
  stepBarOn: { backgroundColor: c.textPrimary },
  body: {
    gap: space[12],
    paddingHorizontal: size.gutter,
    paddingTop: space[8],
    paddingBottom: space[24],
  },
  footer: {
    gap: space[8],
    paddingHorizontal: size.gutter,
    paddingVertical: space[12],
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: c.borderSubtle,
    backgroundColor: c.surfaceCard,
  },
  footerRow: { flexDirection: 'row', alignItems: 'center', gap: space[8] },
  flex: { flex: 1 },
  stack: { gap: space[8] },
  row: {
    gap: space[2],
    paddingVertical: space[8],
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: c.borderSubtle,
  },
  input: {
    ...typography.body,
    minHeight: size.touch,
    paddingHorizontal: space[12],
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: c.borderSubtle,
    borderRadius: radius.ctl,
    color: c.textPrimary,
    backgroundColor: c.surfaceCard,
  },
});
