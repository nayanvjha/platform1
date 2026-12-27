const UNIT: Record<string, string> = {
  mm: 'mm',
  sq_m: 'sq m',
  sq_ft: 'sq ft',
  running_m: 'm',
  running_ft: 'ft',
  nos: 'nos',
  pair: 'pairs',
  sheet: 'sheets',
};
export const unitWords = (u: string | null) => (u ? (UNIT[u] ?? u.replace(/_/g, ' ')) : '');

export function figure(v: number | null, unit: string | null): string {
  if (v === null) return 'None';
  return `${v.toLocaleString('en-IN', { maximumFractionDigits: 2 })} ${unitWords(unit)}`.trim();
}
