import { namedStyles } from '@tatva/ai';
import { WorkspaceSettings, type TurnIntent } from '@tatva/contracts';

/**
 * AI-08 follow-up (gen 5, run c067a396): the settings a chat restyle queues.
 *
 * The card said "Japandi restyle" but the three looks were all Modern Indian: the turn copied the
 * room's saved settings, and a saved `style_id` is a chosen style, which the brief puts ahead of a
 * style the member's words name (`candidateStyles`). The style the member asks for now wins:
 * 1. a library style the direction (the card's words) names, resolved to its row, or, with no
 *    row, no saved style at all, so the worker reads it from the words,
 * 2. else the intent's own `style_id` (a library slug with no row here drops the saved style),
 * 3. else the saved style stays (a "make it warmer" keeps the room's style).
 * Confirm runs this again over the stored request, so a proposal stored before a fix follows it.
 * The queued settings are saved as the room's draft, so the new style is the room's style after.
 */
export async function turnGenerationSettings(
  saved: WorkspaceSettings,
  intent: Extract<TurnIntent, { kind: 'generate' }>,
  styleIdFor: (slugOrId: string) => Promise<string | null>,
): Promise<WorkspaceSettings> {
  const { style_id: savedStyle, ...rest } = saved;
  let style: string | null | undefined = savedStyle;
  // Gen 9 (run e4126e0c): the card said "Japandi look" but the run kept the saved Modern Indian.
  // The style the card's own words name is the promise, so it wins over the intent's style_id
  // (which can echo the room's saved style) and over the saved style.
  const named = namedStyles(intent.direction)[0];
  if (named) style = (await styleIdFor(named.slug)) ?? null;
  else if (intent.style_id) {
    const own = await styleIdFor(intent.style_id);
    if (own) style = own;
    else {
      // The intent's slug has no row here: a library style it names drops the saved style, so
      // the worker reads the style from the words instead of reusing the old one.
      const slug = namedStyles(intent.style_id)[0];
      if (slug) style = (await styleIdFor(slug.slug)) ?? null;
    }
  }
  return WorkspaceSettings.parse({
    ...rest,
    prompt: intent.direction,
    ...(style ? { style_id: style } : {}),
    ...(intent.preservation ? { preservation: intent.preservation } : {}),
  });
}
