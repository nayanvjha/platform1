import { namedStyles } from '@tatva/ai';
import { WorkspaceSettings, type TurnIntent } from '@tatva/contracts';

/**
 * AI-08 follow-up (gen 5, run c067a396): the settings a chat restyle queues.
 *
 * The card said "Japandi restyle" but the three looks were all Modern Indian: the turn copied the
 * room's saved settings, and a saved `style_id` is a chosen style, which the brief puts ahead of a
 * style the member's words name (`candidateStyles`). The style the member asks for now wins:
 * 1. the intent's own `style_id` (resolved by the caller),
 * 2. else a library style the direction names, resolved to its id (`styleIdFor`), or, if the
 *    library row cannot be found, no saved style at all, so the worker reads it from the words,
 * 3. else the saved style stays (a "make it warmer" keeps the room's style).
 * The queued settings are saved as the room's draft, so the new style is the room's style after.
 */
export async function turnGenerationSettings(
  saved: WorkspaceSettings,
  intent: Extract<TurnIntent, { kind: 'generate' }>,
  styleIdFor: (slugOrId: string) => Promise<string | null>,
): Promise<WorkspaceSettings> {
  const { style_id: savedStyle, ...rest } = saved;
  let style: string | null | undefined = savedStyle;
  if (intent.style_id) {
    style = (await styleIdFor(intent.style_id)) ?? savedStyle;
  } else {
    const named = namedStyles(intent.direction)[0];
    if (named) style = (await styleIdFor(named.slug)) ?? null;
  }
  return WorkspaceSettings.parse({
    ...rest,
    prompt: intent.direction,
    ...(style ? { style_id: style } : {}),
    ...(intent.preservation ? { preservation: intent.preservation } : {}),
  });
}
