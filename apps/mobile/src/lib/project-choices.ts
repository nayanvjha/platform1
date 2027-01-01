/**
 * The member's homes, as a list to choose from: the design's own home first, and homes that share
 * a name told apart by how much each holds.
 */
export function projectChoices(
  projects: readonly { id: string; name: string; asset_count: number }[],
  first: string | null = null,
): { id: string; name: string; label: string }[] {
  const times = new Map<string, number>();
  for (const p of projects) times.set(p.name, (times.get(p.name) ?? 0) + 1);
  const label = (p: { name: string; asset_count: number }) =>
    (times.get(p.name) ?? 0) > 1
      ? `${p.name}, ${p.asset_count === 1 ? '1 item' : `${p.asset_count} items`}`
      : p.name;
  return [...projects]
    .sort((a, b) => Number(b.id === first) - Number(a.id === first))
    .map((p) => ({ id: p.id, name: p.name, label: label(p) }));
}
