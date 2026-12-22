import { screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
import { HandoverLineCard } from './HandoverParts';
import { LinesCard, ProjectRow, TermsBox, TotalsBox } from './parts';
import { radius } from '@/theme';
import { wrap } from './testing';

/** Atelier Refined on the job pages: rows on the page divided by hairlines, never boxed cards. */
type Box = { type: string; props: { style?: unknown }; children: unknown[] | null };

function boxes(node: unknown, found: Record<string, unknown>[] = []) {
  if (!node || typeof node === 'string') return found;
  for (const n of (Array.isArray(node) ? node : [node]) as Box[]) {
    const s = StyleSheet.flatten(n.props?.style as object) as Record<string, unknown> | undefined;
    if (s?.borderRadius === radius.card && s.backgroundColor) found.push(s);
    (n.children ?? []).forEach((c) => typeof c !== 'string' && boxes(c, found));
  }
  return found;
}

const line = {
  line_key: 'k1',
  label: 'Base cabinets',
  quantity: 4,
  unit: 'nos',
  room: 'Kitchen',
  spec: {},
  result: null,
  note: null,
  changed_in_version: null,
};

it.each([
  [
    'estimate lines',
    <LinesCard key="a">
      <Text>One</Text>
    </LinesCard>,
  ],
  [
    'totals',
    <TotalsBox key="b">
      <Text>One</Text>
    </TotalsBox>,
  ],
  ['terms', <TermsBox key="c" terms="Half before work" />],
  ['a job row', <ProjectRow key="d" title="Kitchen" sub="Asha" pill="active" onPress={() => {}} />],
  [
    'a handover line',
    <HandoverLineCard key="e" line={line as never} disabled={false} onChanges={() => {}} />,
  ],
])('%s is not a boxed card', (_name, node) => {
  wrap(node);
  expect(boxes(screen.toJSON())).toEqual([]);
});
