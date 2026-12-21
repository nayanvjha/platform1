import { namedStyles } from '@tatva/ai';
import { WorkspaceSettings, type TurnIntent } from '@tatva/contracts';

/**
 * AI-08 follow-up (gen 5, run c067a396): the settings a chat restyle queues.
 *
 * The card said "Japandi restyle" but the three looks were all Modern Indian: the turn copied the
 * room's saved settings, and a saved `style_id` is a chosen style, which the brief puts ahead of a
 * style the member's words name (`candidateStyles`). The style the member asks for now wins:
 * 1. the intent's own `style_id`, resolved to a row by `styleIdFor`,
 * 2. else (none, or no row here) a library style the intent or the direction names, resolved to
 *    its row, or, with no row, no saved style at all, so the worker reads it from the words,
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
  const own = intent.style_id ? await styleIdFor(intent.style_id) : null;
  if (own) style = own;
  else {
    // No style of its own, or one the library could not find here: a style the words name (or
    // the intent's slug) still replaces the saved one. Unresolved, the saved style is dropped so
    // the worker reads the style from the words instead of reusing the old one.
    const named = namedStyles(`${intent.style_id ?? ''} ${intent.direction}`)[0];
    if (named) style = (await styleIdFor(named.slug)) ?? null;
  }
  return WorkspaceSettings.parse({
    ...rest,
    prompt: intent.direction,
    ...(style ? { style_id: style } : {}),
    ...(intent.preservation ? { preservation: intent.preservation } : {}),
  });
}
