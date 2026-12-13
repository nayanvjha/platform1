'use client';

/*
 * AHS-P06.5 part 2: the redesign-side photo tools. "What is the picture?" (a photo, a hand sketch or
 * a white 3D model) and "What should Tatva AI do?" (restyle, style from my picture, furnish with my
 * items, soft furnishings only). Rendered only while `ahs_photo_tools` is on; the API drops both
 * values while it is off and refuses them unless compiler c14 is the active prompt row.
 */

import { WorkspaceBaseKind, WorkspaceRedesignTool } from '@tatva/contracts';
import { RadioGroup, type Choice } from './RadioGroup';
import { REDESIGN_TOOLS_COPY as C } from './reference-tools-copy';

/** A photo first (absent: the instruction is unchanged), then the sketch and white model. */
export function baseKindChoices(): Choice<WorkspaceBaseKind | null>[] {
  return [
    { value: null, label: C.base_photo },
    ...WorkspaceBaseKind.options.map((v) => ({ value: v, label: C[`base_${v}`] })),
  ];
}

/** Restyle first (absent: the whole-room restyle as before), then the three tools. */
export function redesignToolChoices(): Choice<WorkspaceRedesignTool | null>[] {
  return [
    { value: null, label: C.tool_restyle },
    ...WorkspaceRedesignTool.options.map((v) => ({ value: v, label: C[`tool_${v}`] })),
  ];
}

/** The line under the tool choice: what the chosen tool needs or keeps. */
export function redesignToolHelp(tool: WorkspaceRedesignTool | null): string {
  return tool ? C[`help_${tool}`] : C.help_restyle;
}

export function BaseKindPicker({
  value,
  onChange,
  disabled,
  describedBy,
}: {
  value: WorkspaceBaseKind | null;
  onChange: (v: WorkspaceBaseKind | null) => void;
  disabled: boolean;
  describedBy?: string;
}) {
  return (
    <RadioGroup
      label={C.base_title}
      kind="compact"
      choices={baseKindChoices()}
      value={value}
      onChange={onChange}
      disabled={disabled}
      describedBy={describedBy}
    />
  );
}

export function RedesignToolPicker({
  value,
  onChange,
  disabled,
  describedBy,
}: {
  value: WorkspaceRedesignTool | null;
  onChange: (v: WorkspaceRedesignTool | null) => void;
  disabled: boolean;
  describedBy?: string;
}) {
  return (
    <RadioGroup
      label={C.tool_title}
      kind="compact"
      choices={redesignToolChoices()}
      value={value}
      onChange={onChange}
      disabled={disabled}
      describedBy={describedBy}
    />
  );
}
