/*
 * AHS-P08.5b (AHS-P06.5 part 2 on the phone): "What is the picture?" (a photo, a hand sketch or a
 * white 3D model) and "What should Tatva AI do?" (restyle, take the style from my picture, furnish
 * with my items, change soft furnishings only). Rendered only while `ahs_photo_tools` is on; the API
 * drops both values while it is off and refuses them unless compiler c14 is active. The values are
 * the contracts' own enums (`WorkspaceBaseKind`, `WorkspaceRedesignTool`); "A photo" and "Restyle"
 * remove the key, as on the web.
 */

import { WorkspaceBaseKind, WorkspaceRedesignTool, type WorkspaceSettings } from '@tatva/contracts';
import { t } from './workspace-copy';
import { WsChips, WsSection, WsText, type ChipOption } from './ws-kit';

const UNSET = 'unset';

/** A photo first (absent: the instruction is unchanged), then the sketch and white model. */
export function baseKindChoices(): ChipOption<string>[] {
  return [
    { value: UNSET, label: t('ws.redesign.base_photo') },
    ...WorkspaceBaseKind.options.map((v) => ({ value: v, label: t(`ws.redesign.base_${v}`) })),
  ];
}

/** Restyle first (absent: the whole-room restyle as before), then the three tools. */
export function redesignToolChoices(): ChipOption<string>[] {
  return [
    { value: UNSET, label: t('ws.redesign.tool_restyle') },
    ...WorkspaceRedesignTool.options.map((v) => ({ value: v, label: t(`ws.redesign.tool_${v}`) })),
  ];
}

/** The line under the tool choice: what the chosen tool needs or keeps. */
export function redesignToolHelp(tool: WorkspaceSettings['photo_tool']): string {
  return tool ? t(`ws.redesign.help_${tool}`) : t('ws.redesign.help_restyle');
}

/** Both steps, after the room state. Hidden for a house front (`exterior_redesign`), as on the web. */
export function RedesignToolSections({
  draft,
  onChange,
  disabled,
}: {
  draft: WorkspaceSettings;
  onChange: (next: WorkspaceSettings) => void;
  disabled: boolean;
}) {
  return (
    <>
      <WsSection title={t('ws.redesign.base_title')}>
        <WsChips
          testID="ws-base-kind"
          label={t('ws.redesign.base_title')}
          options={baseKindChoices()}
          value={draft.base_kind ?? UNSET}
          onChange={(v) => {
            const { base_kind: _was, ...rest } = draft;
            onChange(v === UNSET ? rest : { ...rest, base_kind: WorkspaceBaseKind.parse(v) });
          }}
          disabled={disabled}
        />
        <WsText variant="small" tone="secondary">
          {t('ws.redesign.base_help')}
        </WsText>
      </WsSection>
      <WsSection title={t('ws.redesign.tool_title')}>
        <WsChips
          testID="ws-photo-tool"
          label={t('ws.redesign.tool_title')}
          options={redesignToolChoices()}
          value={draft.photo_tool ?? UNSET}
          onChange={(v) => {
            const { photo_tool: _was, ...rest } = draft;
            onChange(v === UNSET ? rest : { ...rest, photo_tool: WorkspaceRedesignTool.parse(v) });
          }}
          disabled={disabled}
        />
        <WsText variant="small" tone="secondary" testID="ws-photo-tool-help">
          {redesignToolHelp(draft.photo_tool)}
        </WsText>
      </WsSection>
    </>
  );
}
